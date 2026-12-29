// Small declarations for compiling the same Objective-C source on Linux.
// mac/build.command uses the system headers and does not need this file.
#import <objc/objc.h>
#import <stddef.h>
typedef unsigned long NSUInteger;
typedef long WKNavigationActionPolicy;
typedef struct { double x,y; } NSPoint;
typedef struct { double width,height; } NSSize;
typedef struct { NSPoint origin; NSSize size; } NSRect;
#define NSMakeRect(x,y,w,h) ((NSRect){{x,y},{w,h}})
#define NSMakeSize(w,h) ((NSSize){w,h})
enum { WKAudiovisualMediaTypeNone=0, NSWindowStyleMaskTitled=1, NSWindowStyleMaskClosable=2,
 NSWindowStyleMaskMiniaturizable=4, NSWindowStyleMaskResizable=8, NSBackingStoreBuffered=2,
 WKNavigationActionPolicyAllow=1, WKNavigationActionPolicyCancel=0, NSModalResponseOK=1,
 NSApplicationActivationPolicyRegular=0 };
@protocol WKUIDelegate @end
@protocol WKScriptMessageHandlerWithReply @end
@protocol NSApplicationDelegate @end
@protocol WKNavigationDelegate @end
@class WKOpenPanelParameters, NSNotification;
__attribute__((objc_root_class))
@interface NSObject
+ (id)alloc;
+ (instancetype)new;
+ (Class)class;
- (BOOL)isEqual:(id)value;
- (BOOL)isKindOfClass:(Class)c;
@end
@interface NSString:NSObject @end
@interface NSNumber:NSObject
+ (NSNumber*)numberWithBool:(BOOL)value;
@end
@interface NSArray:NSObject @end
@interface NSDictionary:NSObject
- (id)objectForKeyedSubscript:(id)key;
@end
@interface NSURL:NSObject @end
@interface NSData:NSObject
- (id)initWithBase64EncodedString:(NSString*)s options:(NSUInteger)options;
- (BOOL)writeToURL:(NSURL*)url atomically:(BOOL)atomic;
@end
@interface NSMutableData:NSData
- (void)appendData:(NSData*)data;
@end
@interface NSBundle:NSObject
+ (NSBundle*)mainBundle;
- (NSURL*)URLForResource:(NSString*)name withExtension:(NSString*)ext;
@end
@interface NSAppearance:NSObject
+ (NSAppearance*)appearanceNamed:(NSString*)name;
@end
@interface NSWindow:NSObject
- (id)initWithContentRect:(NSRect)frame styleMask:(NSUInteger)mask backing:(NSUInteger)b defer:(BOOL)flag;
@property(copy) NSString *title;
@property BOOL releasedWhenClosed;
@property NSSize contentMinSize;
@property(strong) NSAppearance *appearance;
@property(strong) id contentView;
- (void)center;
- (void)makeKeyAndOrderFront:(id)sender;
@end
@class NSMenu;
@interface NSMenuItem:NSObject
@property(strong) NSMenu *submenu;
@end
@interface NSMenu:NSObject
- (id)initWithTitle:(NSString*)s;
- (NSMenuItem*)addItemWithTitle:(NSString*)s action:(SEL)action keyEquivalent:(NSString*)key;
@end
@interface NSApplication:NSObject
+ (NSApplication*)sharedApplication;
@property(strong) NSMenu *mainMenu;
@property(weak) id delegate;
- (BOOL)setActivationPolicy:(long)policy;
- (void)activateIgnoringOtherApps:(BOOL)v;
- (void)run;
@end
@interface NSSavePanel:NSObject
+ (NSSavePanel*)savePanel;
- (long)runModal;
@property(readonly) NSURL *URL;
@property(copy) NSString *nameFieldStringValue;
@end
@interface NSOpenPanel:NSSavePanel
+ (NSOpenPanel*)openPanel;
@property BOOL allowsMultipleSelection,canChooseDirectories;
@property(readonly) NSArray *URLs;
@end
@interface WKContentWorld:NSObject
+ (WKContentWorld*)pageWorld;
@end
@interface WKUserContentController:NSObject
- (void)addScriptMessageHandlerWithReply:(id)handler contentWorld:(WKContentWorld*)world name:(NSString*)name;
@end
@interface WKWebViewConfiguration:NSObject
@property NSUInteger mediaTypesRequiringUserActionForPlayback;
@property(readonly) WKUserContentController *userContentController;
@end
@interface WKWebView:NSObject
- (id)initWithFrame:(NSRect)frame configuration:(WKWebViewConfiguration*)config;
@property(weak) id UIDelegate,navigationDelegate;
- (id)loadFileURL:(NSURL*)url allowingReadAccessToURL:(NSURL*)access;
@end
@interface NSURLRequest:NSObject
@property(readonly) NSURL *URL;
@end
@interface WKNavigationAction:NSObject
@property(readonly) NSURLRequest *request;
@end
@interface WKFrameInfo:NSObject
- (BOOL)isMainFrame;
@end
@interface WKScriptMessage:NSObject
@property(readonly) WKFrameInfo *frameInfo;
@property(readonly) id body;
@end
