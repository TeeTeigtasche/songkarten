import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

// Der Decoder liegt mit auf GitHub Pages, statt von einem fremden Server zu kommen.
prepareZXingModule({ overrides: { locateFile: (pfad: string, basis: string) => (pfad.endsWith('.wasm') ? wasmUrl : basis + pfad) } })
const leser = new BarcodeDetector({ formats: ['qr_code'] })

export class Scanner {
  private strom: MediaStream | null = null
  private aktiv = false

  /** Meldet jeden erkannten Text. Gibt onText true zurück, endet der Scan und die Kamera geht aus. */
  async start(video: HTMLVideoElement, onText: (text: string) => boolean): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('keine-kamera')
    this.aktiv = true
    const strom = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    if (!this.aktiv) {
      strom.getTracks().forEach((t) => t.stop())
      return
    }
    this.strom = strom
    video.srcObject = strom
    await video.play().catch(() => {})
    void this.schleife(video, onText)
  }

  private async schleife(video: HTMLVideoElement, onText: (text: string) => boolean): Promise<void> {
    while (this.aktiv) {
      if (video.readyState >= 2 && video.videoWidth) {
        const codes = await leser.detect(video).catch(() => [])
        for (const c of codes) {
          if (this.aktiv && onText(c.rawValue)) return this.stop()
        }
      }
      await new Promise((r) => setTimeout(r, 120))
    }
  }

  get hatLicht(): boolean {
    const f = this.strom?.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined
    return f?.torch === true
  }

  async licht(an: boolean): Promise<void> {
    await this.strom?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: an } as MediaTrackConstraintSet] })
  }

  stop(): void {
    this.aktiv = false
    this.strom?.getTracks().forEach((t) => t.stop())
    this.strom = null
  }
}
