/**
 * Fail-first test for BufferManager readback staging buffers.
 *
 * BufferManager.readBuffer copies a GPU buffer into a new MAP_READ staging
 * buffer, maps it, copies the bytes out and unmaps it. The staging buffer is
 * only needed for that one readback. These tests use a recording mock device
 * that counts MAP_READ staging buffers created and destroyed, and check that
 * the number still alive stays bounded across many readbacks, including when a
 * readback fails.
 *
 * The last tests check teardown order: owned buffers are destroyed before the
 * device, and a staging buffer is not destroyed while its mapAsync is pending.
 *
 * Runs without a GPU and does not use the shared mock layer, so it behaves the
 * same with or without a real GPU present.
 */

import { describe, it, expect } from 'vitest';
import { BufferManager } from '../buffer-manager.js';
import { GPUContext } from '../gpu-context.js';

type Event = string;

class MockBuffer {
  label: string;
  size: number;
  usage: number;
  destroyed = false;
  destroyCalls = 0;
  unmapped = false;
  private mapped = false;
  private bytes: Uint8Array;
  private events: Event[];
  mapGate: Promise<void> | null = null;
  mapError: Error | null = null;

  constructor(d: GPUBufferDescriptor, events: Event[]) {
    this.label = d.label ?? '';
    this.size = d.size;
    this.usage = d.usage;
    this.mapped = !!d.mappedAtCreation;
    this.bytes = new Uint8Array(d.size);
    this.events = events;
  }

  get isStaging(): boolean {
    return (this.usage & GPUBufferUsage.MAP_READ) !== 0;
  }

  fill(values: Float32Array): void {
    new Uint8Array(values.buffer, values.byteOffset, values.byteLength).forEach((b, i) => {
      this.bytes[i] = b;
    });
  }

  copyFrom(src: MockBuffer, srcOffset: number, dstOffset: number, size: number): void {
    this.bytes.set(src.bytes.subarray(srcOffset, srcOffset + size), dstOffset);
  }

  async mapAsync(_mode: number): Promise<void> {
    if (this.mapGate) await this.mapGate;
    if (this.mapError) throw this.mapError;
    if (this.destroyed) throw new Error('mapAsync on a destroyed buffer');
    this.mapped = true;
  }

  getMappedRange(offset = 0, size?: number): ArrayBuffer {
    if (!this.mapped) throw new Error('Buffer is not mapped');
    if (this.destroyed) throw new Error('getMappedRange on a destroyed buffer');
    return this.bytes.slice(offset, offset + (size ?? this.size - offset)).buffer;
  }

  unmap(): void {
    this.mapped = false;
    this.unmapped = true;
  }

  destroy(): void {
    this.destroyCalls += 1;
    this.destroyed = true;
    this.events.push(`destroy:${this.isStaging ? 'staging' : 'buffer'}:${this.label}`);
  }
}

function makeDevice() {
  const events: Event[] = [];
  const created: MockBuffer[] = [];
  let nextMapGate: Promise<void> | null = null;
  let nextMapError: Error | null = null;

  const device = {
    createBuffer(descriptor: GPUBufferDescriptor) {
      const b = new MockBuffer(descriptor, events);
      if (b.isStaging) {
        b.mapGate = nextMapGate;
        b.mapError = nextMapError;
        nextMapGate = null;
        nextMapError = null;
      }
      created.push(b);
      return b;
    },
    createCommandEncoder() {
      const copies: Array<() => void> = [];
      return {
        copyBufferToBuffer(
          src: MockBuffer,
          srcOffset: number,
          dst: MockBuffer,
          dstOffset: number,
          size: number
        ) {
          copies.push(() => dst.copyFrom(src, srcOffset, dstOffset, size));
        },
        finish() {
          return { copies };
        },
      };
    },
    queue: {
      submit(buffers: Array<{ copies: Array<() => void> }>) {
        for (const cb of buffers) for (const copy of cb.copies) copy();
      },
      writeBuffer() {},
    },
    destroy() {
      events.push('destroy:device');
    },
  };

  const staging = () => created.filter((b) => b.isStaging);
  return {
    device: device as unknown as GPUDevice,
    events,
    created,
    staging,
    liveStaging: () => staging().filter((b) => !b.destroyed).length,
    holdNextMap: (gate: Promise<void>) => {
      nextMapGate = gate;
    },
    failNextMap: (err: Error) => {
      nextMapError = err;
    },
  };
}

function source(mock: ReturnType<typeof makeDevice>, values: Float32Array, label = 'src') {
  const m = new BufferManager(mock.device);
  const handle = m.createBuffer({
    size: values.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    label,
  });
  mock.created[mock.created.length - 1].fill(values);
  return { m, handle };
}

describe('BufferManager readback staging buffers', () => {
  it('keeps the live staging buffer count bounded across N readbacks', async () => {
    const mock = makeDevice();
    const values = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const { m, handle } = source(mock, values);

    const N = 25;
    let maxLive = 0;
    for (let i = 0; i < N; i++) {
      const result = await m.readBuffer(handle);
      expect(Array.from(result.data)).toEqual(Array.from(values));
      maxLive = Math.max(maxLive, mock.liveStaging());
    }

    expect(mock.staging().length).toBe(N);
    expect(maxLive).toBeLessThanOrEqual(1);
    expect(mock.liveStaging()).toBe(0);
  });

  it('destroys each staging buffer after it is unmapped', async () => {
    const mock = makeDevice();
    const { m, handle } = source(mock, new Float32Array([9, 8]));
    await m.readBuffer(handle);
    const s = mock.staging()[0];
    expect(s.unmapped).toBe(true);
    expect(s.destroyed).toBe(true);
  });

  it('destroys the staging buffer when mapAsync rejects', async () => {
    const mock = makeDevice();
    const { m, handle } = source(mock, new Float32Array([1, 2]));
    mock.failNextMap(new Error('mapping failed'));
    await expect(m.readBuffer(handle)).rejects.toThrow('mapping failed');
    expect(mock.staging().length).toBe(1);
    expect(mock.liveStaging()).toBe(0);
  });

  it('destroys the staging buffer when the copy cannot be issued', async () => {
    const mock = makeDevice();
    const { m, handle } = source(mock, new Float32Array([1, 2]));
    (mock.device as unknown as { createCommandEncoder: () => unknown }).createCommandEncoder =
      () => {
        throw new Error('encoder failed');
      };
    await expect(m.readBuffer(handle)).rejects.toThrow('encoder failed');
    expect(mock.liveStaging()).toBe(0);
  });

  it('does not count released staging buffers as allocated memory', async () => {
    const mock = makeDevice();
    const values = new Float32Array([1, 2, 3, 4]);
    const { m, handle } = source(mock, values);
    const before = m.getTotalAllocatedBytes();
    for (let i = 0; i < 5; i++) await m.readBuffer(handle);
    expect(m.getTotalAllocatedBytes()).toBe(before);
  });

  it('keeps overlapping readbacks independent', async () => {
    const mock = makeDevice();
    const values = new Float32Array([4, 3, 2, 1]);
    const { m, handle } = source(mock, values);
    const results = await Promise.all([m.readBuffer(handle), m.readBuffer(handle)]);
    for (const r of results) expect(Array.from(r.data)).toEqual(Array.from(values));
    expect(mock.staging().length).toBe(2);
    expect(mock.liveStaging()).toBe(0);
  });
});

describe('teardown order', () => {
  it('destroys owned buffers before the device', async () => {
    const mock = makeDevice();
    const { m, handle } = source(mock, new Float32Array([1, 2, 3, 4]));
    await m.readBuffer(handle);

    // Same order a caller uses: release the owner's buffers, then the context.
    m.destroyAll();
    const ctx = Object.create(GPUContext.prototype) as GPUContext;
    Object.assign(ctx, { _device: mock.device, _adapter: {}, _capabilities: {}, _destroyed: false });
    ctx.destroy();

    const deviceAt = mock.events.indexOf('destroy:device');
    expect(deviceAt).toBeGreaterThan(-1);
    const bufferDestroys = mock.events
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.startsWith('destroy:buffer') || e.startsWith('destroy:staging'));
    expect(bufferDestroys.length).toBeGreaterThan(0);
    for (const { i } of bufferDestroys) expect(i).toBeLessThan(deviceAt);
    expect(mock.created.every((b) => b.destroyed)).toBe(true);
  });

  it('does not destroy a staging buffer while its mapAsync is pending', async () => {
    const mock = makeDevice();
    const { m, handle } = source(mock, new Float32Array([5, 6, 7, 8]));

    let release!: () => void;
    mock.holdNextMap(new Promise<void>((res) => (release = res)));
    const pending = m.readBuffer(handle);
    // Let the readback reach its pending mapAsync.
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(mock.staging().length).toBe(1);

    const s = mock.staging()[0];
    m.destroyAll();
    expect(s.destroyed).toBe(false);

    release();
    const result = await pending;
    expect(Array.from(result.data)).toEqual([5, 6, 7, 8]);
    expect(s.destroyed).toBe(true);
    expect(s.destroyCalls).toBe(1);
    expect(mock.liveStaging()).toBe(0);
  });
});
