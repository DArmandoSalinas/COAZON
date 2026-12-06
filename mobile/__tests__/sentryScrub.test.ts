import { dropBreadcrumb, scrubEvent, scrubText } from '../services/sentryScrub';

describe('crash report scrubbing', () => {
  const event = {
    event_id: 'abc',
    level: 'error',
    platform: 'javascript',
    release: 'com.coazon.app@1.1.0+9',
    environment: 'production',
    timestamp: 1,
    user: { id: '42', email: 'a@b.com', ip_address: '1.2.3.4' },
    request: { url: 'https://api/x?email=a@b.com', headers: { Authorization: 'Bearer t' }, data: '130/80' },
    extra: { note: 'mareo con Losartan' },
    server_name: 'iPhone de Diego',
    tags: { area: 'notifications.handler', secret: 'Metformina 850' },
    breadcrumbs: [{ category: 'ui.input', message: 'Losartan 50 mg' }],
    spans: [{ description: 'GET https://api/medications?name=Losartan' }],
    contexts: {
      device: { model: 'iPhone14,5', name: 'iPhone de Diego', id: 'UUID-1', family: 'iOS', simulator: false },
      os: { name: 'iOS', version: '18.1', kernel_version: 'Darwin 24' },
      app: { app_version: '1.1.0', app_build: '9', device_app_hash: 'hash' },
      culture: { locale: 'es-MX' },
    },
    exception: {
      values: [
        {
          type: 'Error',
          value: 'Presión 185/100 de a@b.com tomó Losartan',
          stacktrace: {
            frames: [{ filename: 'app:///index.bundle', function: 'save', lineno: 10, colno: 3, vars: { sys: 185 }, context_line: 'x' }],
          },
        },
      ],
    },
  };

  it('keeps only stack, release, environment and coarse device info', () => {
    const out = scrubEvent(event) as Record<string, any>;
    const text = JSON.stringify(out);
    for (const bad of ['user', 'request', 'breadcrumbs', 'extra', 'server_name', 'spans', 'a@b.com', 'Losartan',
      'Metformina', '185', '130/80', 'Authorization', 'UUID-1', 'Diego', 'es-MX', 'vars', 'context_line', 'Darwin', 'hash']) {
      expect(text).not.toContain(bad);
    }
    expect(out.release).toBe('com.coazon.app@1.1.0+9');
    expect(out.environment).toBe('production');
    expect(out.exception.values[0].type).toBe('Error');
    expect(out.exception.values[0].stacktrace.frames[0]).toEqual({
      filename: 'app:///index.bundle', function: 'save', lineno: 10, colno: 3,
    });
    expect(out.tags).toEqual({ area: 'notifications.handler' });
    expect(out.contexts.device).toEqual({ model: 'iPhone14,5', family: 'iOS', simulator: false });
  });

  it('scrubs the free-text message and cuts it', () => {
    const out = scrubEvent({ message: 'BP 130/80 for a@b.com see https://x.y/z?q=1 ' + 'x'.repeat(400) }) as any;
    expect(out.message).not.toMatch(/130\/80|a@b\.com|https:/);
    expect(out.message.length).toBeLessThanOrEqual(200);
    expect(scrubText('glucosa 250 mg/dL')).toContain('[redacted-measure]');
  });

  it('drops every breadcrumb', () => {
    expect(dropBreadcrumb()).toBeNull();
  });
});
