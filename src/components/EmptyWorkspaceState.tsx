import { FileAudio, FileVideo, ShieldCheck } from 'lucide-react';

export function EmptyWorkspaceState() {
  return (
    <section
      id="workflow"
      aria-label="Ringkasan alur ekstraksi media"
      className="mt-2 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
    >
      <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileVideo className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
            <h3>01. Ekstraksi MP4 &amp; Auto-Muxing</h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Daftar resolusi dari 144p hingga 4K ditampilkan beserta FPS dan penanda audio bawaan. Resolusi tinggi otomatis digabungkan dengan track audio menggunakan FFmpeg.
          </p>
        </div>

        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileAudio className="h-4 w-4 text-slate-800 shrink-0" aria-hidden="true" />
            <h3>02. Konversi Audio MP3</h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Pilih bitrate 320 kbps, 192 kbps, atau 128 kbps dengan estimasi ukuran file berdasarkan durasi video asli dan metadata judul otomatis.
          </p>
        </div>

        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <h3>03. Sanitasi Nama File &amp; Progres</h3>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Karakter ilegal di sistem operasi dibersihkan secara otomatis dari judul video sebelum berkas dikirim ke browser dengan pemantauan progres langsung.
          </p>
        </div>
      </div>
    </section>
  );
}
