/**
 * Fail-first test for BufferManager initial uploads.
 *
 * Initial data used to be written through a mapping created with
 * mappedAtCreation, via getMappedRange(). The mock below models a host that
 * refuses external ArrayBuffers (Electron's main process): getMappedRange()
 * returns a detached copy of the mapping, so writes into it never reach the
 * buffer, exactly as the package's shared mock in setup.ts behaves. A correct
 * upload path must not depend on writing through that mapping.
 *
 * Runs without a GPU. Run with SNN_FORCE_MOCK=1.
 */

import { describe, it, expect } from 'vitest';
import { BufferManager } from '../buffer-manager.js';

interface CreateRecord {
  descriptor: GPUBufferDescriptor;
  buffer: RecordingBuffer;
}

class RecordingBuffer {
  label: string;
  size: number;
  usage: number;
  mapped: boolean;
  unmapped = false;
  bytes: Uint8Array;
  mappedRangeCalls = 0;

  constructor(d: GPUBufferDescriptor) {
    this.label = d.label ?? '';
    this.size = d.size;
    this.usage = d.usage;
    this.mapped = !!d.mappedAtCreation;
    this.bytes = new Uint8Array(d.size); // zero-initialized, as the spec requires
  }

  getMappedRange(offset = 0, size?: number): ArrayBuffer {
    this.mappedRangeCalls += 1;
    if (!this.mapped) throw new Error('Buffer is not mapped');
    // Detached copy: writes into it are not written back to the buffer.
    return this.bytes.slice(offset, offset + (size ?? this.size - offset)).buffer;
  }

  unmap(): void {
    this.mapped = false;
    this.unmapped = true;
  }
}

interface WriteRecord {
  buffer: RecordingBuffer;
  offset: number;
  bytes: Uint8Array;
}

function makeDevice() {
  const creates: CreateRecord[] = [];
  const writes: WriteRecord[] = [];
  const device = {
    createBuffer(descriptor: GPUBufferDescriptor) {
      const buffer = new RecordingBuffer(descriptor);
      creates.push({ descriptor, buffer });
      return buffer;
    },
    queue: {
      writeBuffer(
        buffer: RecordingBuffer,
        bufferOffset: number,
        data: ArrayBuffer | ArrayBufferView,
        dataOffset = 0,
        size?: number
      ) {
        if ((buffer.usage & GPUBufferUsage.COPY_DST) === 0) {
          throw new Error('writeBuffer: destination lacks COPY_DST');
        }
        const isView = ArrayBuffer.isView(data);
        const ab = isView ? (data as ArrayBufferView).buffer : (data as ArrayBuffer);
        const base = isView ? (data as ArrayBufferView).byteOffset : 0;
        const elem = isView ? ((data as any).BYTES_PER_ELEMENT ?? 1) : 1;
        const total = isView
          ? (data as ArrayBufferView).byteLength
          : (data as ArrayBuffer).byteLength;
        const start = base + dataOffset * elem;
        const len = size === undefined ? total - dataOffset * elem : size * elem;
        if (len % 4 !== 0 || bufferOffset % 4 !== 0) {
          throw new Error('writeBuffer: offset and size must be multiples of 4');
        }
        if (bufferOffset + len > buffer.size) {
          throw new Error('writeBuffer: write exceeds buffer size');
        }
        const bytes = new Uint8Array(ab, start, len).slice();
        buffer.bytes.set(bytes, bufferOffset);
        writes.push({ buffer, offset: bufferOffset, bytes });
      },
    },
  };
  return { device: device as unknown as GPUDevice, creates, writes };
}

const f32 = (a: Float32Array | Uint8Array) =>
  Array.from(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));

describe('BufferManager initial uploads (no mapped-at-creation write)', () => {
  it(
    'createBuffer with initialData: no mappedAtCreation, one queue.writeBuffer, identical bytes',
    () => {
    const { device, creates, writes } = makeDevice();
    const m = new BufferManager(device);
    const data = new Float32Array([1.5, -2.25, 3.0, 4.75]);

    const h = m.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE,
      label: 'init',
      initialData: data,
    });
    const rec = creates[0];

    expect(rec.descriptor.mappedAtCreation ?? false).toBe(false);
    expect(rec.buffer.mappedRangeCalls).toBe(0);
    expect(writes.length).toBe(1);
    expect(writes[0].buffer).toBe(rec.buffer);
    expect(writes[0].offset).toBe(0);
    expect(Array.from(writes[0].bytes)).toEqual(f32(data));
    expect(Array.from(rec.buffer.bytes)).toEqual(f32(data));
    expect(rec.descriptor.usage & GPUBufferUsage.COPY_DST).toBe(GPUBufferUsage.COPY_DST);
    expect(rec.descriptor.usage & GPUBufferUsage.STORAGE).toBe(GPUBufferUsage.STORAGE);
    expect(h.size).toBe(16);
  });

  it('createStorageBuffer(Float32Array) uploads the same bytes without mapping', () => {
    const { device, creates, writes } = makeDevice();
    const m = new BufferManager(device);
    const data = new Float32Array([7, 8, 9]);

    const h = m.createStorageBuffer(data, 'storage');
    const rec = creates[0];

    expect(rec.descriptor.mappedAtCreation ?? false).toBe(false);
    expect(rec.buffer.mappedRangeCalls).toBe(0);
    expect(writes.length).toBe(1);
    expect(Array.from(rec.buffer.bytes)).toEqual(f32(data));
    expect(h.size).toBe(12);
  });

  it('createUniformBuffer pads to 16 bytes with zeros and uploads the data', () => {
    const { device, creates, writes } = makeDevice();
    const m = new BufferManager(device);
    const data = new Float32Array([1, 2, 3]); // 12 bytes -> 16-byte uniform

    const h = m.createUniformBuffer(data.buffer, 'uniform');
    const rec = creates[0];

    expect(h.size).toBe(16);
    expect(rec.descriptor.size).toBe(16);
    expect(rec.descriptor.mappedAtCreation ?? false).toBe(false);
    expect(rec.buffer.mappedRangeCalls).toBe(0);
    expect(writes.length).toBe(1);
    expect(Array.from(rec.buffer.bytes)).toEqual([...f32(data), 0, 0, 0, 0]);
  });

  it('createZeroBuffer uploads zeros without mapping', () => {
    const { device, creates } = makeDevice();
    const m = new BufferManager(device);
    m.createZeroBuffer(5, 'zeros');
    const rec = creates[0];
    expect(rec.descriptor.size).toBe(20);
    expect(rec.descriptor.mappedAtCreation ?? false).toBe(false);
    expect(rec.buffer.mappedRangeCalls).toBe(0);
    expect(Array.from(rec.buffer.bytes)).toEqual(new Array(20).fill(0));
  });

  it(
    'Uint32Array initialData keeps the previous source selection (whole underlying buffer)',
    () => {
    const { device, creates } = makeDevice();
    const m = new BufferManager(device);
    const backing = new Uint32Array([10, 20, 30, 40]);
    const view = backing.subarray(1, 3); // old code read from the start of backing.buffer
    m.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      initialData: view,
    });
    expect(Array.from(creates[0].buffer.bytes)).toEqual(f32(backing));
  });

  it('Float32Array view initialData uploads only the view bytes', () => {
    const { device, creates } = makeDevice();
    const m = new BufferManager(device);
    const backing = new Float32Array([10, 20, 30, 40]);
    const view = backing.subarray(1, 3);
    m.createBuffer({
      size: 8,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      initialData: view,
    });
    expect(Array.from(creates[0].buffer.bytes)).toEqual(f32(view));
  });

  it(
    'explicit mappedAtCreation: true with initialData ends unmapped with the data uploaded',
    () => {
    const { device, creates } = makeDevice();
    const m = new BufferManager(device);
    const data = new Float32Array([5, 6]);
    m.createBuffer({
      size: 8,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      initialData: data,
      mappedAtCreation: true,
    });
    const rec = creates[0];
    expect(rec.descriptor.mappedAtCreation ?? false).toBe(false);
    expect(rec.buffer.mappedRangeCalls).toBe(0);
    expect(Array.from(rec.buffer.bytes)).toEqual(f32(data));
  });

  it('mappedAtCreation: true without initialData still creates a mapped buffer', () => {
    const { device, creates, writes } = makeDevice();
    const m = new BufferManager(device);
    m.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
    expect(creates[0].descriptor.mappedAtCreation).toBe(true);
    expect(creates[0].descriptor.usage).toBe(GPUBufferUsage.STORAGE);
    expect(writes.length).toBe(0);
  });

  it('no initialData: usage and mappedAtCreation are unchanged, nothing is written', () => {
    const { device, creates, writes } = makeDevice();
    const m = new BufferManager(device);
    const h = m.createBuffer({ size: 7, usage: GPUBufferUsage.STORAGE, label: 'plain' });
    expect(creates[0].descriptor.usage).toBe(GPUBufferUsage.STORAGE);
    expect(creates[0].descriptor.mappedAtCreation ?? false).toBe(false);
    expect(creates[0].descriptor.size).toBe(8);
    expect(h.size).toBe(8);
    expect(writes.length).toBe(0);
  });

  it(
    'mappedAtCreation: false with initialData keeps the old behaviour (throws, not mapped)',
    () => {
    const { device } = makeDevice();
    const m = new BufferManager(device);
    expect(() =>
      m.createBuffer({
        size: 8,
        usage: GPUBufferUsage.STORAGE,
        initialData: new Float32Array([1, 2]),
        mappedAtCreation: false,
      })
    ).toThrow('Buffer is not mapped');
  });
});
