/**
 * Keep app data out of iCloud / iTunes backups on iOS.
 *
 * 1. Info.plist: RCTAsyncStorageExcludeFromBackup = true. AsyncStorage (the
 *    offline health cache and the dose queue) already defaults to this; the key
 *    pins it so a library default change cannot silently turn backup on.
 * 2. AppDelegate: on every launch, set NSURLIsExcludedFromBackupKey = YES on
 *    the app's Documents, Library/Application Support, and Library/Caches
 *    directories. The flag on a directory covers everything inside it, and it
 *    is re-applied each launch because a restore or migration can drop it.
 *
 * Tokens are in expo-secure-store (Keychain), not in these directories.
 * Android is covered by android.allowBackup = false in app.json.
 *
 * Native change: needs a new EAS build. An OTA update cannot apply it.
 */
const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

const MARKER = '// coazon: exclude app data from iCloud backup';

const SWIFT_SNIPPET = `
    ${MARKER}
    for directory in [FileManager.SearchPathDirectory.documentDirectory, .applicationSupportDirectory, .cachesDirectory] {
      if var url = FileManager.default.urls(for: directory, in: .userDomainMask).first {
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
      }
    }
`;

const OBJC_SNIPPET = `
  ${MARKER}
  for (NSNumber *dir in @[@(NSDocumentDirectory), @(NSApplicationSupportDirectory), @(NSCachesDirectory)]) {
    NSURL *url = [[NSFileManager defaultManager] URLsForDirectory:(NSSearchPathDirectory)dir.unsignedIntegerValue inDomains:NSUserDomainMask].firstObject;
    if (url) {
      [[NSFileManager defaultManager] createDirectoryAtURL:url withIntermediateDirectories:YES attributes:nil error:nil];
      [url setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
    }
  }
`;

function addToAppDelegate(src, language) {
  if (src.includes(MARKER)) return src;
  if (language === 'swift') {
    const re = /(didFinishLaunchingWithOptions[^)]*\)\s*->\s*Bool\s*\{)/;
    if (!re.test(src)) throw new Error('withExcludeFromBackup: could not find didFinishLaunchingWithOptions in AppDelegate.swift');
    return src.replace(re, `$1${SWIFT_SNIPPET}`);
  }
  const re = /(didFinishLaunchingWithOptions:\(NSDictionary \*\)launchOptions\s*\{)/;
  if (!re.test(src)) throw new Error('withExcludeFromBackup: could not find didFinishLaunchingWithOptions in AppDelegate');
  return src.replace(re, `$1${OBJC_SNIPPET}`);
}

module.exports = function withExcludeFromBackup(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.RCTAsyncStorageExcludeFromBackup = true;
    return cfg;
  });
  config = withAppDelegate(config, (cfg) => {
    cfg.modResults.contents = addToAppDelegate(cfg.modResults.contents, cfg.modResults.language);
    return cfg;
  });
  return config;
};

module.exports.addToAppDelegate = addToAppDelegate;
module.exports.MARKER = MARKER;
