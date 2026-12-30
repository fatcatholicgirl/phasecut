// Keep the original AAC packets. Decode other supported audio locally and
// convert it to 48 kHz stereo AAC in blocks, without buffering the full PCM.
#include <libavutil/audio_fifo.h>
#include <libswresample/swresample.h>

static AVCodecContext *soundDec, *soundEnc;
static SwrContext *swr;
static AVAudioFifo *fifo;
static AVRational soundTime;
static int64_t audioClock = AV_NOPTS_VALUE;
static int audioCap = 0;

static int keep_audio(AVPacket *p) {
    if (audioCount == audioCap) {
        int cap = audioCap ? audioCap * 2 : 1024;
        AVPacket **grown = av_realloc_array(audio, cap, sizeof(*audio));
        NEED(grown);
        audio = grown;
        audioCap = cap;
    }
    audio[audioCount++] = p;
    return 0;
}

static int init_audio(void) {
    soundTime = ai->time_base;
    audio = NULL;
    audioCap = 0;
    if (ai->codecpar->codec_id == AV_CODEC_ID_AAC) return 0;
    const AVCodec *reader = avcodec_find_decoder(ai->codecpar->codec_id);
    const AVCodec *aac = avcodec_find_encoder(AV_CODEC_ID_AAC);
    NEED(reader && aac);
    soundDec = avcodec_alloc_context3(reader);
    soundEnc = avcodec_alloc_context3(aac);
    NEED(soundDec && soundEnc);
    CHECK(avcodec_parameters_to_context(soundDec, ai->codecpar));
    soundDec->pkt_timebase = ai->time_base;
    CHECK(avcodec_open2(soundDec, reader, NULL));
    soundTime = soundEnc->time_base = (AVRational){1,48000};
    soundEnc->sample_rate = 48000;
    soundEnc->sample_fmt = AV_SAMPLE_FMT_FLTP;
    soundEnc->ch_layout = (AVChannelLayout)AV_CHANNEL_LAYOUT_STEREO;
    soundEnc->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
    soundEnc->bit_rate = 192000;
    CHECK(avcodec_open2(soundEnc, aac, NULL));
    fifo = av_audio_fifo_alloc(soundEnc->sample_fmt, 2, soundEnc->frame_size);
    NEED(fifo);
    return 0;
}

static int push_audio(AVFrame *f) {
    CHECK(avcodec_send_frame(soundEnc, f));
    for (;;) {
        AVPacket *p = av_packet_alloc();
        NEED(p);
        int ret = avcodec_receive_packet(soundEnc, p);
        if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {av_packet_free(&p); break;}
        CHECK(ret);
        CHECK(keep_audio(p));
    }
    return 0;
}

static int resample_audio(AVFrame *f) {
    if (f && !swr) {
        if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC)
            av_channel_layout_default(&f->ch_layout, f->ch_layout.nb_channels);
        CHECK(swr_alloc_set_opts2(&swr, &soundEnc->ch_layout, soundEnc->sample_fmt, 48000,
                                  &f->ch_layout, f->format, f->sample_rate, 0, NULL));
        CHECK(swr_init(swr));
        audioClock = f->pts == AV_NOPTS_VALUE ? 0 : av_rescale_q(f->pts, ai->time_base, soundTime);
    }
    if (!swr) return 0;
    int needed = swr_get_out_samples(swr, f ? f->nb_samples : 0);
    NEED(needed >= 0 && needed < 1000000);
    uint8_t *samples[2];
    CHECK(av_samples_alloc(samples, NULL, 2, FFMAX(needed,32), soundEnc->sample_fmt, 0));
    int nb = swr_convert(swr, samples, FFMAX(needed,32),
                         f ? (const uint8_t **)f->extended_data : NULL, f ? f->nb_samples : 0);
    CHECK(nb);
    if (nb) NEED(av_audio_fifo_write(fifo, (void **)samples, nb) == nb);
    av_freep(&samples[0]);
    int size = soundEnc->frame_size;
    while (av_audio_fifo_size(fifo) >= size || (!f && av_audio_fifo_size(fifo))) {
        AVFrame *out = av_frame_alloc();
        NEED(out);
        out->format = soundEnc->sample_fmt;
        out->sample_rate = 48000;
        out->ch_layout = (AVChannelLayout)AV_CHANNEL_LAYOUT_STEREO;
        out->nb_samples = FFMIN(av_audio_fifo_size(fifo), size);
        CHECK(av_frame_get_buffer(out, 0));
        NEED(av_audio_fifo_read(fifo, (void **)out->data, out->nb_samples) == out->nb_samples);
        out->pts = audioClock; audioClock += out->nb_samples;
        CHECK(push_audio(out));
        av_frame_free(&out);
    }
    return 0;
}

static int read_audio(AVPacket *p) {
    if (!soundEnc) {
        if (!p) return 0;
        AVPacket *copy = av_packet_clone(p);
        NEED(copy);
        CHECK(keep_audio(copy));
        return 0;
    }
    CHECK(avcodec_send_packet(soundDec, p));
    AVFrame *f = av_frame_alloc();
    NEED(f);
    for (;;) {
        int ret = avcodec_receive_frame(soundDec, f);
        if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) break;
        CHECK(ret);
        CHECK(resample_audio(f));
        av_frame_unref(f);
    }
    av_frame_free(&f);
    if (!p) {CHECK(resample_audio(NULL)); CHECK(push_audio(NULL));}
    return 0;
}
