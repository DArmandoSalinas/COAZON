// eslint-disable-next-line @typescript-eslint/no-var-requires
const plugin = require('../plugins/withExcludeFromBackup');

const SWIFT = `public class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}`;

describe('withExcludeFromBackup', () => {
  it('excludes Documents, Application Support, and Caches at launch (Swift)', () => {
    const out: string = plugin.addToAppDelegate(SWIFT, 'swift');
    expect(out).toContain(plugin.MARKER);
    expect(out).toContain('isExcludedFromBackup = true');
    for (const dir of ['documentDirectory', 'applicationSupportDirectory', 'cachesDirectory']) expect(out).toContain(dir);
    // Runs before anything else in didFinishLaunching.
    expect(out.indexOf(plugin.MARKER)).toBeLessThan(out.indexOf('let delegate'));
  });

  it('is idempotent', () => {
    const once: string = plugin.addToAppDelegate(SWIFT, 'swift');
    expect(plugin.addToAppDelegate(once, 'swift')).toBe(once);
  });

  it('fails loudly when the anchor is missing', () => {
    expect(() => plugin.addToAppDelegate('class Nope {}', 'swift')).toThrow(/didFinishLaunchingWithOptions/);
  });
});
