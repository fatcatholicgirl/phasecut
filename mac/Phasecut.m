// Native host. No local server, network requests or bundled browser runtime.
#ifdef CROSS_BUILD
#import "Cross.h"
#else
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#endif

@interface Editor : NSObject <WKUIDelegate, WKScriptMessageHandlerWithReply, NSApplicationDelegate, WKNavigationDelegate, NSWindowDelegate>
@end

static BOOL discardConfirmed;

@implementation Editor {
    NSWindow *window;
    WKWebView *web;
    NSURL *entry;
    NSURL *destination;
    NSMutableData *output;
}

- (void)confirmDiscard:(void (^)(BOOL proceed))done {
    if (discardConfirmed || !web) { done(YES); return; }
    [web evaluateJavaScript:@"typeof dirty!=='undefined'&&!!dirty" completionHandler:^(id result, NSError *error) {
        BOOL unsaved = !error && [result respondsToSelector:@selector(boolValue)] && [result boolValue];
        if (!unsaved) { done(YES); return; }
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"Discard unsaved edits?";
        alert.informativeText = @"Closing Phasecut will discard the current timeline and effects.";
        [alert addButtonWithTitle:@"Cancel"];
        [alert addButtonWithTitle:@"Discard"];
        done([alert runModal] == NSAlertSecondButtonReturn);
    }];
}

- (BOOL)windowShouldClose:(NSWindow *)sender {
    if (discardConfirmed) return YES;
    [self confirmDiscard:^(BOOL proceed) {
        if (!proceed) return;
        discardConfirmed = YES;
        [sender close];
    }];
    return NO;
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    if (discardConfirmed) return NSTerminateNow;
    [self confirmDiscard:^(BOOL proceed) {
        if (proceed) discardConfirmed = YES;
        [app replyToApplicationShouldTerminate:proceed];
    }];
    return NSTerminateLater;
}

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    [config.userContentController addScriptMessageHandlerWithReply:self
                                                     contentWorld:WKContentWorld.pageWorld
                                                             name:@"saveVideo"];
    NSRect frame = NSMakeRect(0, 0, 1280, 800);
    window = [[NSWindow alloc] initWithContentRect:frame
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                  NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    window.title = @"Phasecut";
    window.releasedWhenClosed = NO;
    window.contentMinSize = NSMakeSize(860, 570);
    window.appearance = [NSAppearance appearanceNamed:@"NSAppearanceNameDarkAqua"];
    window.delegate = self;
    web = [[WKWebView alloc] initWithFrame:frame configuration:config];
    web.UIDelegate = self;
    web.navigationDelegate = self;
    window.contentView = web;
    entry = [NSBundle.mainBundle URLForResource:@"Phasecut" withExtension:@"html"];
    [web loadFileURL:entry allowingReadAccessToURL:entry];
    [window center];
    [window makeKeyAndOrderFront:nil];
    [NSApplication.sharedApplication activateIgnoringOtherApps:YES];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {
    return YES;
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    decide([action.request.URL isEqual:entry] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)params
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray *))finish {
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.allowsMultipleSelection = NO;
    panel.canChooseDirectories = NO;
    finish([panel runModal] == NSModalResponseOK ? panel.URLs : nil);
}

// Only the user-selected save URL is writable. Keep the destination intact
// until all chunks arrive, then atomically replace the selected file.
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
    NSDictionary *body = message.body;
    if (!message.frameInfo.isMainFrame || ![body isKindOfClass:NSDictionary.class]) {
        reply(nil, @"Invalid request");
        return;
    }
    if (body[@"name"]) {
        NSSavePanel *panel = NSSavePanel.savePanel;
        panel.nameFieldStringValue = body[@"name"];
        if ([panel runModal] != NSModalResponseOK) { reply(@NO, nil); return; }
        destination = panel.URL;
        output = [NSMutableData new];
    } else if (body[@"data"] && output) {
        NSData *piece = [[NSData alloc] initWithBase64EncodedString:body[@"data"] options:0];
        if (!piece) { reply(nil, @"Invalid media"); return; }
        [output appendData:piece];
    } else if (body[@"finish"] || body[@"cancel"]) {
        BOOL ok = body[@"cancel"] || [output writeToURL:destination atomically:YES];
        output = nil;
        destination = nil;
        if (!ok) { reply(nil, @"Save failed"); return; }
    } else { reply(nil, @"No active export"); return; }
    reply(@YES, nil);
}
@end

static NSMenu *addMenu(NSMenu *bar, NSString *title) {
    NSMenuItem *item = [bar addItemWithTitle:title action:NULL keyEquivalent:@""];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:title];
    item.submenu = menu;
    return menu;
}

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        NSMenu *bar = [NSMenu new];
        NSMenu *main = addMenu(bar, @"Phasecut");
        [main addItemWithTitle:@"Hide Phasecut" action:@selector(hide:) keyEquivalent:@"h"];
        [main addItemWithTitle:@"Quit Phasecut" action:@selector(terminate:) keyEquivalent:@"q"];
        NSMenu *edit = addMenu(bar, @"Edit");
        [edit addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
        [edit addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
        [edit addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
        [edit addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
        NSMenu *windows = addMenu(bar, @"Window");
        [windows addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
        [windows addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"];
        app.mainMenu = bar;
        static Editor *editor;
        editor = [Editor new];
        app.delegate = editor;
        [app run];
    }
    return 0;
}
