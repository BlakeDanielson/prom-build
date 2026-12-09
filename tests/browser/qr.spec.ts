import { test, expect } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
const event = '20000000-0000-0000-0000-000000000001',
  pass = 'a'.repeat(64),
  credential = 'nightlight:v1:' + 'b'.repeat(64);
const svg = renderToStaticMarkup(
  createElement(QRCodeSVG, { value: credential, size: 480, marginSize: 4, level: 'M' }),
).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
test('camera decodes QR pixels and duplicate scans cannot toggle attendance', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  await page.addInitScript(
    ({ svg }) => {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 480;
          const image = new Image();
          image.src = 'data:image/svg+xml;base64,' + btoa(svg);
          await image.decode();
          canvas.getContext('2d')!.drawImage(image, 0, 0);
          return canvas.captureStream(10);
        },
      });
    },
    { svg },
  );
  let version = 0,
    resolves = 0,
    saves = 0;
  const person = () => ({
    id: '30000000-0000-0000-0000-000000000001',
    name: 'QR Fictional Guest',
    external_id: 'QR-001',
    version,
    admission_status: 'cleared',
    status: ['not_arrived', 'inside', 'departed'][version],
    checked_in_at: version ? new Date().toISOString() : null,
    checked_out_at: version === 2 ? new Date().toISOString() : null,
  });
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const args = route.request().postDataJSON(),
      name = route.request().url().split('/').pop();
    expect(args.p_token).toBe(pass);
    expect(args.p_event).toBe(event);
    if (name === 'door_snapshot') {
      await route.fulfill({
        json: {
          event: { name: 'QR rehearsal', venue: 'Hall' },
          operator: 'Test volunteer',
          as_of: new Date().toISOString(),
          attendees: [person()],
        },
      });
      return;
    }
    expect(args.p_credential).toBe(credential);
    if (name === 'resolve_ticket') {
      resolves++;
      await route.fulfill({ json: person() });
      return;
    }
    expect(name).toBe('record_ticket_attendance');
    saves++;
    expect(args.p_expected_version).toBe(version);
    version++;
    await route.fulfill({ json: { outcome: 'saved', action: args.p_action } });
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm check-in', exact: true })).toBeVisible();
  expect(saves).toBe(0);
  expect(resolves).toBe(1);
  await expect(page.getByRole('button', { name: 'Stop camera', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect(page.getByText(/QR Fictional Guest: check-in confirmed/)).toBeVisible();
  await page.getByRole('button', { name: 'Scan next ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Stop camera', exact: true }).click();
  await page.getByText('More options', { exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Scan or paste ticket code', exact: true })
    .fill(credential);
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  // A duplicate scan is a loud, named refusal, never a second write.
  const refusal = page.getByRole('alert');
  await expect(refusal.getByRole('heading', { name: 'Already inside' })).toBeVisible();
  await expect(
    refusal.getByText(/^QR Fictional Guest checked in at .+\. No attendance changed\.$/),
  ).toBeVisible();
  await expect(refusal.getByText('Roster ID: QR-001', { exact: true })).toBeVisible();
  expect(saves).toBe(1);
  await page.getByRole('button', { name: 'Check out', exact: true }).click();
  // Decode the same QR from a PNG file through the real image path.
  const png = await page.evaluate(async (svg) => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 480;
    const image = new Image();
    image.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await image.decode();
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas.toDataURL().split(',')[1];
  }, svg);
  await page.getByLabel('Upload ticket image', { exact: true }).setInputFiles({
    name: 'fictional-ticket.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.getByRole('button', { name: 'Confirm check-out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm check-out', exact: true }).click();
  await expect(page.getByText('QR-001 · Departed', { exact: true })).toBeVisible();
  expect(saves).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
test('camera denial and foreign codes fail without attendance writes', async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        throw new DOMException('Denied', 'NotAllowedError');
      },
    });
  });
  let lookups = 0;
  await page.route('**/rest/v1/rpc/*', async (route) => {
    if (route.request().url().endsWith('/door_snapshot'))
      await route.fulfill({
        json: {
          event: { name: 'Test event' },
          operator: 'Test volunteer',
          as_of: new Date().toISOString(),
          attendees: [],
        },
      });
    else if (route.request().url().endsWith('/explain_ticket_refusal'))
      // A database without the refusal lookup yet: the door falls back to the generic refusal.
      await route.fulfill({
        status: 404,
        json: { code: 'PGRST202', message: 'Could not find the function' },
      });
    else {
      expect(route.request().url()).toContain('resolve_ticket');
      lookups++;
      await route.fulfill({ status: 400, json: { code: '22023', message: 'Ticket unavailable' } });
    }
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  await expect(page.getByText(/Camera unavailable or permission denied/)).toBeVisible();
  await page.getByText('More options', { exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Scan or paste ticket code', exact: true })
    .fill('https://unrelated.example/ticket');
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  await expect(
    page.getByRole('alert').getByRole('heading', { name: 'Not a Schoolstub ticket' }),
  ).toBeVisible();
  expect(lookups).toBe(0);
  await page
    .getByRole('textbox', { name: 'Scan or paste ticket code', exact: true })
    .fill(credential);
  await page.getByRole('button', { name: 'Look up QR ticket', exact: true }).click();
  await expect(
    page.getByRole('alert').getByRole('heading', { name: 'Ticket not accepted' }),
  ).toBeVisible();
  expect(lookups).toBe(1);
  await expect(page.getByRole('button', { name: /Confirm check/ })).toHaveCount(0);
});

test('one camera session pauses for review/save and resumes without extra taps', async ({
  page,
  context,
}) => {
  test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, 'Requires configured test build.');
  const codes = [credential, 'nightlight:v1:' + 'c'.repeat(64)];
  const frames = codes.map((value) =>
    renderToStaticMarkup(
      createElement(QRCodeSVG, { value, size: 480, marginSize: 4, level: 'M' }),
    ).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '),
  );
  await page.addInitScript(
    ({ frames }) => {
      const camera = {
        starts: 0,
        stream: null as MediaStream | null,
        frame: async (_index: number) => {},
      };
      Object.assign(window, { testCamera: camera });
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          camera.starts++;
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 480;
          const images = await Promise.all(
            frames.map(async (svg) => {
              const img = new Image();
              img.src = 'data:image/svg+xml;base64,' + btoa(svg);
              await img.decode();
              return img;
            }),
          );
          // A real camera continuously delivers frames. A single canvas paint can be dropped
          // while the mobile preview scrolls out of view during confirmation.
          let selected = 0;
          const paint = () => {
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 480, 480);
            if (selected >= 0) ctx.drawImage(images[selected], 0, 0);
          };
          camera.frame = async (index) => {
            selected = index;
            paint();
          };
          paint();
          camera.stream = canvas.captureStream(10);
          const pump = setInterval(paint, 100);
          const track = camera.stream.getVideoTracks()[0],
            stop = track.stop.bind(track);
          track.stop = () => {
            clearInterval(pump);
            stop();
          };
          return camera.stream;
        },
      });
    },
    { frames },
  );
  const frame = async (index: number) =>
    page.evaluate(async (index) => {
      await (
        window as unknown as { testCamera: { frame: (index: number) => Promise<void> } }
      ).testCamera.frame(index);
    }, index);
  const cameraState = () =>
    page.evaluate(() => {
      const camera = (window as unknown as { testCamera: { starts: number; stream: MediaStream } })
        .testCamera;
      return { starts: camera.starts, state: camera.stream.getVideoTracks()[0].readyState };
    });
  const versions = [0, 0];
  let resolves = 0,
    saves = 0,
    releaseSave: () => void = () => {};
  const person = (index: number) => ({
    id: `30000000-0000-0000-0000-00000000000${index + 1}`,
    name: `Continuous Guest ${index + 1}`,
    external_id: `CAM-00${index + 1}`,
    version: versions[index],
    admission_status: 'cleared',
    status: ['not_arrived', 'inside', 'departed'][versions[index]],
    checked_in_at: versions[index] ? '2026-12-03T01:00:00Z' : null,
    checked_out_at: null,
  });
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const name = route.request().url().split('/').pop(),
      args = route.request().postDataJSON();
    if (name === 'door_snapshot') {
      await route.fulfill({
        json: {
          event: { name: 'Continuous rehearsal' },
          operator: 'Test volunteer',
          as_of: new Date().toISOString(),
          attendees: [person(0), person(1)],
        },
      });
      return;
    }
    const index = codes.indexOf(args.p_credential);
    expect(index).toBeGreaterThanOrEqual(0);
    if (name === 'resolve_ticket') {
      resolves++;
      await route.fulfill({ json: person(index) });
      return;
    }
    expect(name).toBe('record_ticket_attendance');
    expect(args.p_action).toBe('check_in');
    expect(args.p_expected_version).toBe(versions[index]);
    saves++;
    await new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    versions[index]++;
    await route.fulfill({ json: { outcome: 'saved', action: args.p_action } });
  });
  await page.goto(`/door?event=${event}#pass=${pass}`);
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Continuous Guest 1', exact: true }),
  ).toBeVisible();
  await frame(1);
  await page.waitForTimeout(900);
  expect(resolves).toBe(1);
  expect(saves).toBe(0);
  await expect(page.getByRole('button', { name: 'Check out', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Continuous Guest 2', exact: true }),
  ).toBeVisible();
  expect(await cameraState()).toEqual({ starts: 1, state: 'live' });
  expect(saves).toBe(0);
  await page.getByRole('button', { name: 'Confirm check-in', exact: true }).click();
  await expect.poll(() => saves).toBe(1);
  await expect(page.getByLabel('Ticket camera preview')).toBeVisible();
  await frame(0);
  await page.waitForTimeout(900);
  expect(resolves).toBe(2);
  expect(await cameraState()).toEqual({ starts: 1, state: 'live' });
  releaseSave();
  // New ticket opens immediately after confirmed save, without Scan next or Start camera.
  await expect(
    page.getByRole('heading', { name: 'Continuous Guest 1', exact: true }),
  ).toBeVisible();
  expect(resolves).toBe(3);
  expect(saves).toBe(1);
  expect(await cameraState()).toEqual({ starts: 1, state: 'live' });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForTimeout(900);
  expect(resolves).toBe(3); // Same ticket remaining in view is suppressed.
  await frame(-1);
  await page.waitForTimeout(900);
  await frame(0);
  await expect(
    page.getByRole('heading', { name: 'Continuous Guest 1', exact: true }),
  ).toBeVisible();
  expect(resolves).toBe(4);
  expect(saves).toBe(1);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  // The running loop uses the current mode, never silently toggles direction.
  await page.getByRole('button', { name: 'Check out', exact: true }).click();
  await frame(1);
  await expect(page.getByRole('button', { name: 'Confirm check-out', exact: true })).toBeVisible();
  expect(saves).toBe(1);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await context.setOffline(true);
  await expect(page.getByText(/Offline. Attendance cannot be confirmed/)).toBeVisible();
  expect(await cameraState()).toEqual({ starts: 1, state: 'ended' });
  expect(saves).toBe(1);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Refresh attendance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  await expect.poll(cameraState).toEqual({ starts: 2, state: 'live' });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(cameraState).toEqual({ starts: 2, state: 'ended' });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: 'Start camera', exact: true }).click();
  await expect.poll(cameraState).toEqual({ starts: 3, state: 'live' });
  await page.getByRole('button', { name: 'End this device session', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Open your private volunteer link' }),
  ).toBeVisible();
  expect(await cameraState()).toEqual({ starts: 3, state: 'ended' });
});
