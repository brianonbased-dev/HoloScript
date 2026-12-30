/**
 * The sound of a struck bell, worked out here from how wide the bell is: no recording, no file and no
 * address. (SpatialAudioRenderer plays sound files, which a scene from a stranger may not name.)
 *
 * A browser lets a page be heard only after its visitor has tapped it. Until `wake` is called from a
 * tap nothing sounds, and nothing is kept to sound later.
 */

/** GUESSES: a 6 cm bell's lowest note, and what rings with it (times its pitch, how loud, seconds to fade). */
const NOTE = 1250;
const PARTS = [[1, 1, 1.1], [2.02, 0.55, 0.7], [2.76, 0.4, 0.45], [4.1, 0.25, 0.25], [5.4, 0.18, 0.12]];
const LASTS = 3;

/** One stroke, as the sound's own numbers. A bell twice as wide sounds an octave lower. */
export function stroke(across: number, rate: number) {
  const wave = new Float32Array(LASTS * rate);
  for (const [times, loud, fade] of PARTS) {
    const turn = (Math.PI * 2 * NOTE * times * (0.06 / across)) / rate;
    if (turn < Math.PI) for (let i = 0; i < wave.length; i++) wave[i] += 0.12 * loud * Math.sin(turn * i) * Math.exp(-i / (fade * rate));
  }
  return wave;
}

export class Bell {
  private heard?: AudioContext;
  private readonly made = new Map<number, AudioBuffer>();

  /** Call it from a tap. */
  wake(): void {
    if (typeof AudioContext === 'undefined') return;
    this.heard ??= new AudioContext();
    if (this.heard.state !== 'running') void this.heard.resume();
  }

  /** One fall of the hammer. */
  ring(across: number): void {
    const { heard } = this;
    if (heard?.state !== 'running') return;
    let sound = this.made.get(across);
    if (!sound) {
      const wave = stroke(across, heard.sampleRate);
      sound = heard.createBuffer(1, wave.length, heard.sampleRate);
      sound.copyToChannel(wave, 0);
      this.made.set(across, sound);
    }
    const source = heard.createBufferSource();
    source.buffer = sound;
    source.connect(heard.destination);
    source.start();
  }

  close(): void {
    void this.heard?.close();
    this.heard = undefined;
  }
}
