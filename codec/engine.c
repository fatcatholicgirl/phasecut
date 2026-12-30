/* Phasecut's offline packet processor. One job per isolated Web Worker.
 * Build and license information in codec/README.md. */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/display.h>
#include <libavutil/opt.h>
#include <libswscale/swscale.h>

#define LIMIT 7200
#define HOLD (-1)
#define CHECK(x) do { int err_ = (x); if (err_ < 0) { fprintf(stderr, "%s: %s\n", #x, av_err2str(err_)); return -1; } } while (0)
#define NEED(x) do { if (!(x)) { fprintf(stderr, "Failed: %s\n", #x); return -1; } } while (0)
EM_JS(void, progress, (int pass, int done, int total), {
  self.postMessage({pass,done,total});
});

static AVPacket *packets[LIMIT];
static uint32_t motion[LIMIT];
static AVCodecContext *mp4, *h264;
static AVFormatContext *src, *dst;
static AVStream *vi, *ai, *vo, *ao;
static int frames, fps, count, written, audioIndex, audioCount, turns;
static int64_t byteCount, origin;
static AVPacket **audio;
static AVFrame *scaled, *pic;
static struct SwsContext *sws, *analysis;
static uint8_t sample[160*90*3+64], previous[160*90*3+64];
static int quality, penalty, speed, crf;
static const char *speeds[] = {"ultrafast","superfast","veryfast","faster","fast","medium","slow","slower","veryslow"};

static int left, top, cropW, cropH;
static AVRational tb;
#include "audio.h"

EMSCRIPTEN_KEEPALIVE uint32_t *scores(void) { return motion; }

static AVFrame *image(int w, int h) {
    AVFrame *f = av_frame_alloc();
    if (!f) return NULL;
    f->format = AV_PIX_FMT_YUV420P;
    f->width = w; f->height = h;
    if (av_frame_get_buffer(f, 32) < 0) av_frame_free(&f);
    return f;
}

static int open_encoder(AVCodecContext **enc, const char *name, int w, int h, int final) {
    const AVCodec *codec = avcodec_find_encoder_by_name(name);
    NEED(codec);
    AVCodecContext *c = *enc = avcodec_alloc_context3(codec);
    NEED(c);
    c->width = w; c->height = h;
    c->pix_fmt = AV_PIX_FMT_YUV420P;
    c->time_base = tb;
    c->framerate = av_inv_q(tb);
    c->max_b_frames = 0;
    c->thread_count = 1;
    if (final) {
        c->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
        c->gop_size = fps * 2;
        CHECK(av_opt_set(c->priv_data, "preset", speeds[speed], 0));
        CHECK(av_opt_set(c->priv_data, "tune", "zerolatency", 0));
        c->rc_max_rate = 11000000;
        c->rc_buffer_size = 22000000;
        CHECK(av_opt_set_int(c->priv_data, "crf", crf, 0));
        CHECK(av_opt_set(c->priv_data, "profile", "high", 0));
    } else {
        // Explicit picture types below are the only permitted I/P decisions.
        c->gop_size = LIMIT + 1;
        c->strict_std_compliance = FF_COMPLIANCE_EXPERIMENTAL;
        c->flags |= AV_CODEC_FLAG_QSCALE;
        c->global_quality = FF_QP2LAMBDA * quality;
        CHECK(av_opt_set_int(c->priv_data, "intra_penalty", penalty, 0));
        CHECK(av_opt_set_int(c->priv_data, "sc_threshold", 1000000000, 0));
    }
    return avcodec_open2(c, codec, NULL);
}

// Crop in coded coordinates, then turn the result upright for phone footage.
static int convert(AVFrame *in) {
    NEED(in->width >= left + cropW && in->height >= top + cropH);
    in->crop_left = left; in->crop_top = top;
    in->crop_right = in->width - left - cropW;
    in->crop_bottom = in->height - top - cropH;
    CHECK(av_frame_apply_cropping(in, AV_FRAME_CROP_UNALIGNED));
    AVFrame *to = turns ? scaled : pic;
    CHECK(av_frame_make_writable(to));
    sws = sws_getCachedContext(sws, in->width, in->height, in->format,
          to->width, to->height, AV_PIX_FMT_YUV420P, SWS_BILINEAR, NULL, NULL, NULL);
    NEED(sws);
    CHECK(sws_scale(sws, (const uint8_t *const *)in->data, in->linesize,
                    0, in->height, to->data, to->linesize));
    if (!turns) return 0;
    CHECK(av_frame_make_writable(pic));
    for (int plane = 0; plane < 3; plane++) {
        int w = to->width >> !!plane, h = to->height >> !!plane;
        for (int y = 0; y < h; y++) {
            const uint8_t *row = to->data[plane] + y * to->linesize[plane];
            for (int x = 0; x < w; x++) {
                int dx = turns == 1 ? h-1-y : turns == 2 ? w-1-x : y;
                int dy = turns == 1 ? x : turns == 2 ? h-1-y : w-1-x;
                pic->data[plane][dy * pic->linesize[plane] + dx] = row[x];
            }
        }
    }
    return 0;
}

// Encode one slot in the clean reference stream, retaining the compressed packet.
static int compress_frame(const int *keys) {
    int key = keys[count] != 0;
    // Same mean absolute RGB-change ranking as the kit. All samples have
    // the same size, so the sum produces exactly the same ordering as the mean.
    int pitch[4] = {pic->width < pic->height ? 270 : 480,0,0,0};
    uint8_t *planes[] = {sample,NULL,NULL,NULL};
    CHECK(sws_scale(analysis, (const uint8_t *const *)pic->data, pic->linesize, 0, pic->height, planes, pitch));
    uint32_t diff = 0;
    for (int i = 0; i < 160*90*3; i++) diff += abs((int)sample[i] - previous[i]);
    memcpy(previous, sample, 160*90*3);
    motion[count] = count ? diff : 0;
    pic->quality = mp4->global_quality;
    pic->pts = count;
    pic->pict_type = key ? AV_PICTURE_TYPE_I : AV_PICTURE_TYPE_P;
    CHECK(avcodec_send_frame(mp4, pic));
    AVPacket *pkt = packets[count] = av_packet_alloc();
    NEED(pkt);
    CHECK(avcodec_receive_packet(mp4, pkt));
    NEED(!!(pkt->flags & AV_PKT_FLAG_KEY) == key && pkt->pts == count);
    byteCount += pkt->size;
    if (byteCount > 256LL * 1024 * 1024) return -3;
    if (!(++count % 8)) progress(1, count, frames);
    return 0;
}

EMSCRIPTEN_KEEPALIVE int prepare(int rate, int n, int muted, int w, int h,
                 int x, int y, int cw, int ch, int vw, int vh, const int *keys, int q, int intra) {
    NEED(q>=1 && q<=31 && intra>=0 && intra<=1073741823);
    quality = q; penalty = intra;
    av_log_set_level(AV_LOG_ERROR);
    NEED(rate > 0 && rate <= 120 && n >= 2 && n <= LIMIT && keys[0]);
    NEED(w >= 16 && h >= 16 && w <= 1920 && h <= 1920 && !(w%2 || h%2));
    NEED(vw > 0 && vh > 0 && x >= 0 && y >= 0 && cw > 0 && ch > 0 && x+cw <= vw && y+ch <= vh);
    frames = n; fps = rate; tb = (AVRational){1,rate};
    CHECK(avformat_open_input(&src, "/source/video", NULL, NULL));
    CHECK(avformat_find_stream_info(src, NULL));
    int v = av_find_best_stream(src, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0);
    CHECK(v);
    vi = src->streams[v];
    int a = muted ? -1 : av_find_best_stream(src, AVMEDIA_TYPE_AUDIO, -1, v, NULL, 0);
    if (a >= 0) {
        ai = src->streams[a];
        if (init_audio() < 0) return -2;
    }
    AVCodecParameters *vp = vi->codecpar;
    const AVCodec *decoder = avcodec_find_decoder(vp->codec_id);
    NEED(decoder && vp->width > 0 && vp->height > 0 && (int64_t)vp->width*vp->height <= 16777216);
    AVCodecContext *dec = avcodec_alloc_context3(decoder);
    NEED(dec);
    CHECK(avcodec_parameters_to_context(dec, vp));
    dec->thread_count = 1;
    dec->max_pixels = 16777216;
    CHECK(avcodec_open2(dec, decoder, NULL));

    const AVPacketSideData *matrix = av_packet_side_data_get(vp->coded_side_data,
                                        vp->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
    if (matrix && matrix->size >= 36) {
        double angle = av_display_rotation_get((const int32_t *)matrix->data);
        if (isfinite(angle)) turns = ((int)lround(-angle / 90.) + 4) % 4;
    }
    double l = x/(double)vw, t = y/(double)vh, rw = cw/(double)vw, rh = ch/(double)vh;
    for (int i = 0; i < turns; i++) {
        double old = l, oldw = rw;
        l = t; t = 1 - old - oldw; rw = rh; rh = oldw;
    }
    left = FFMAX(0, (int)lround(l * vp->width)) & ~1;
    top = FFMAX(0, (int)lround(t * vp->height)) & ~1;
    cropW = FFMIN(vp->width - left, (int)lround(rw * vp->width));
    cropH = FFMIN(vp->height - top, (int)lround(rh * vp->height));
    NEED(cropW > 0 && cropH > 0);
    pic = image(w,h);
    if (turns) scaled = image(turns%2 ? h : w, turns%2 ? w : h);
    analysis = sws_getContext(w, h, AV_PIX_FMT_YUV420P, w < h ? 90 : 160, w < h ? 160 : 90,
                              AV_PIX_FMT_RGB24, SWS_BICUBIC, NULL, NULL, NULL);
    NEED(pic && (!turns || scaled) && analysis);
    CHECK(open_encoder(&mp4, "mpeg4", w, h, 0));

    AVPacket *p = av_packet_alloc();
    AVFrame *in = av_frame_alloc();
    NEED(p && in);
    int seen = 0;
    for (;;) {
        int end = av_read_frame(src, p);
        if (end < 0 && end != AVERROR_EOF) return -1;
        if (end >= 0 && p->stream_index == a) {
            if (read_audio(p) < 0) return -2;
        } else if (end < 0 || p->stream_index == v) {
            CHECK(avcodec_send_packet(dec, end < 0 ? NULL : p));
            for (;;) {
                int r = avcodec_receive_frame(dec, in);
                if (r == AVERROR(EAGAIN) || r == AVERROR_EOF) break;
                CHECK(r);
                int64_t pts = in->best_effort_timestamp;
                if (pts == AV_NOPTS_VALUE) return -1;
                if (!seen) origin = pts;
                int64_t target = av_rescale_q(pts-origin, vi->time_base, tb);
                if (target > frames + rate) return -1;
                while (seen && count < target && count < frames) {
                    int err = compress_frame(keys); if (err < 0) return err;
                }
                CHECK(convert(in));
                av_frame_unref(in);
                seen++;
            }
        }
        av_packet_unref(p);
        if (end < 0) break;
    }
    if (ai && read_audio(NULL) < 0) return -2;
    NEED(seen && frames-count <= rate);
    while (count < frames) {
        int err = compress_frame(keys); if (err < 0) return err;
    }
    av_packet_free(&p); av_frame_free(&in);
    avcodec_free_context(&dec); avcodec_free_context(&mp4);
    av_frame_free(&scaled); sws_freeContext(sws); sws_freeContext(analysis);
    return count;
}

static int mux_video(AVFrame *frame) {
    CHECK(avcodec_send_frame(h264, frame));
    AVPacket *p = av_packet_alloc();
    NEED(p);
    for (;;) {
        int r = avcodec_receive_packet(h264, p);
        if (r == AVERROR(EAGAIN) || r == AVERROR_EOF) break;
        CHECK(r);
        NEED(p->pts == written);
        p->duration = 1;
        av_packet_rescale_ts(p, tb, vo->time_base);
        p->stream_index = vo->index;
        CHECK(av_interleaved_write_frame(dst, p));
        written++;
        while (audioIndex < audioCount) {
            AVPacket *q = audio[audioIndex];
            int64_t start = av_rescale_q(origin, vi->time_base, soundTime);
            if (av_compare_ts(q->pts - start, soundTime, written, tb) >= 0) break;
            q->pts -= start; q->dts -= start;
            av_packet_rescale_ts(q, soundTime, ao->time_base);
            q->stream_index = ao->index;
            CHECK(av_interleaved_write_frame(dst, q));
            av_packet_free(&audio[audioIndex++]);
        }
    }
    av_packet_free(&p);
    return 0;
}

EMSCRIPTEN_KEEPALIVE int bake(const int *map, int out_crf, int preset) {
    NEED(out_crf >= 0 && out_crf <= 51 && preset >= 0 && preset < 9);
    speed = preset; crf = out_crf;
    NEED(count == frames && count > 1);
    const AVCodec *codec = avcodec_find_decoder(AV_CODEC_ID_MPEG4);
    NEED(codec);
    AVCodecContext *dec = avcodec_alloc_context3(codec);
    NEED(dec);
    dec->thread_count = 1;
    CHECK(avcodec_open2(dec, codec, NULL));
    CHECK(open_encoder(&h264, "libx264", pic->width, pic->height, 1));
    CHECK(avformat_alloc_output_context2(&dst, NULL, "mp4", "/output.mp4"));
    vo = avformat_new_stream(dst, NULL);
    NEED(vo);
    vo->time_base = tb;
    vo->avg_frame_rate = av_inv_q(tb);
    CHECK(avcodec_parameters_from_context(vo->codecpar, h264));
    if (audioCount) {
        ao = avformat_new_stream(dst, NULL);
        NEED(ao);
        if (soundEnc) CHECK(avcodec_parameters_from_context(ao->codecpar, soundEnc));
        else CHECK(avcodec_parameters_copy(ao->codecpar, ai->codecpar));
        ao->codecpar->codec_tag = 0;
        ao->time_base = soundTime;
    }
    CHECK(avio_open(&dst->pb, "/output.mp4", AVIO_FLAG_WRITE));
    AVDictionary *opts = NULL;
    av_dict_set(&opts, "movflags", "+faststart", 0);
    CHECK(avformat_write_header(dst, &opts));
    av_dict_free(&opts);
    AVFrame *f = av_frame_alloc(), *held = av_frame_alloc();
    AVPacket *p = av_packet_alloc();
    NEED(f && held && p);
    int decoded = 0, holds = 0;
    for (int i = 0; i <= frames; i++) {
        if (i < frames) {
            int donor = map[i];
            if (donor == HOLD) {
                // Break: feed nothing. The last decoded picture is repeated and
                // the next mapped packet keeps referencing frames never decoded.
                holds++;
            } else {
                NEED(donor >= 0 && donor < frames);
                // A donor that overwrites its own slot must not hide a keyframe,
                // unless the donor itself is a deliberate keyframe repeat.
                if (i != donor && !(packets[donor]->flags & AV_PKT_FLAG_KEY))
                    NEED(!(packets[i]->flags & AV_PKT_FLAG_KEY));
                // Keep the compressed payload intact. Only assign the destination
                // timestamps. Reusing this decoder keeps the wrong reference live.
                CHECK(av_packet_ref(p, packets[donor]));
                p->pts = p->dts = i;
                CHECK(avcodec_send_packet(dec, p));
                av_packet_unref(p);
            }
        } else CHECK(avcodec_send_packet(dec, NULL));
        for (;;) {
            int r = avcodec_receive_frame(dec, f);
            if (r == AVERROR(EAGAIN) || r == AVERROR_EOF) break;
            CHECK(r);
            f->pts = written;
            f->pict_type = AV_PICTURE_TYPE_NONE;
            f->flags &= ~AV_FRAME_FLAG_KEY;
            CHECK(mux_video(f));
            av_frame_unref(held);
            CHECK(av_frame_ref(held, f));
            decoded++;
            av_frame_unref(f);
        }
        if (i < frames && map[i] == HOLD) {
            NEED(held->data[0]);
            held->pts = written;
            held->pict_type = AV_PICTURE_TYPE_NONE;
            held->flags &= ~AV_FRAME_FLAG_KEY;
            CHECK(mux_video(held));
        }
        if (!(i%8)) progress(2, i, frames);
    }
    CHECK(mux_video(NULL));
    NEED(decoded + holds == frames && written == frames);
    CHECK(av_write_trailer(dst));
    CHECK(avio_closep(&dst->pb));
    return written;
}
