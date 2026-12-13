export class Animation {
  frame = null;
  data = null;
  playing = false;
  title = '';
  month = null;
  pending = false;
  generation = 0;
  request = 0;

  async load({ data, title }, month = null) {
    const request = ++this.request;
    if (typeof ImageDecoder !== 'function' || !await ImageDecoder.isTypeSupported('image/gif')) {
      throw new Error('GIFを再生できるシステムが見つかりません。');
    }
    const decoder = new ImageDecoder({ data, type: 'image/gif' });
    let first;
    try {
      await decoder.tracks.ready;
      if (!decoder.tracks.selectedTrack?.frameCount) throw new Error('GIFに表示できるフレームがありません。');
      first = (await decoder.decode({ frameIndex: 0 })).image;
    } catch (error) {
      decoder.close();
      throw error;
    }
    if (request !== this.request) {
      first.close();
      decoder.close();
      return false;
    }
    this.clear();
    this.data = decoder;
    this.title = title;
    this.month = month;
    this.frame = first;
    this.index = 0;
    this.playing = this.count > 1;
    this.next = performance.now() + this.duration;
    return true;
  }

  get duration() { return Math.max(20, (this.frame?.duration || 100000) / 1000); }
  get count() { return this.data?.tracks.selectedTrack?.frameCount ?? 0; }

  async tick(now) {
    if (!this.playing || this.count < 2 || this.pending || now < this.next) return false;
    this.pending = true;
    const generation = this.generation, data = this.data;
    const index = (this.index + 1) % this.count;
    try {
      const { image } = await data.decode({ frameIndex: index });
      if (generation !== this.generation || !this.playing) { image.close(); return false; }
      this.frame?.close();
      this.frame = image;
      this.index = index;
      this.next = Math.max(now - 70, this.next) + this.duration;
      return true;
    } catch {
      if (generation === this.generation) this.playing = false;
      return false;
    } finally {
      if (generation === this.generation) this.pending = false;
    }
  }

  toggle() {
    if (this.count < 2) return;
    this.playing = !this.playing;
    if (this.playing) this.next = performance.now() + this.duration;
  }

  clear() {
    this.request++;
    this.generation++;
    this.frame?.close();
    this.data?.close();
    this.frame = null;
    this.data = null;
    this.playing = false;
    this.pending = false;
    this.title = '';
    this.month = null;
  }
}
