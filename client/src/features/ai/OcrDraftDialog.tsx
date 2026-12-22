import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, FileImage, LoaderCircle, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

type OcrResponse = {
  reviewRequired: true;
  draft: {
    status: 'DRAFT';
    modelGenerated: boolean;
    generatedAt: string;
    note: string;
    extracted: Record<string, unknown>;
  };
};

export default function OcrDraftDialog({
  endpoint,
  title,
  onClose,
}: {
  endpoint: string;
  title: string;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<OcrResponse | null>(null);
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Vui lòng chọn ảnh PNG, JPG hoặc WEBP.');
      const body = new FormData();
      body.append('file', file);
      const response = await apiFetch<OcrResponse>(endpoint, { method: 'POST', body });
      return response.data;
    },
    onSuccess: setResult,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 px-4 py-8" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="ocr-dialog-title" className="w-full max-w-xl rounded-lg border border-line bg-white shadow-md">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <div><p className="text-xs font-medium uppercase tracking-wide text-accent">AI · OCR bản nháp</p><h2 id="ocr-dialog-title" className="mt-1 text-lg font-semibold">{title}</h2></div>
          <button type="button" aria-label="Đóng OCR" onClick={onClose} className="rounded-md p-2 text-muted hover:bg-slate-50"><X size={16} /></button>
        </header>
        <div className="space-y-4 p-5">
          <p className="text-sm leading-6 text-muted">Chỉ nhận ảnh PNG, JPG hoặc WEBP tối đa 10MB. Kết quả chỉ là bản nháp để người phụ trách đối chiếu; hệ thống không tự xác nhận thanh toán hoặc ghi điểm danh.</p>
          <label className="block text-xs font-medium text-muted">Ảnh cần đọc
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setResult(null); upload.reset(); }} className="mt-1.5 block w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium" />
          </label>
          {file && <div className="flex items-center gap-3 rounded-md border border-line bg-slate-50 p-3"><FileImage size={18} className="shrink-0 text-brand" /><span className="min-w-0 truncate text-xs text-ink">{file.name}</span>{file.type.startsWith('image/') && <img src={URL.createObjectURL(file)} alt="Xem trước ảnh OCR" className="ml-auto h-14 w-14 rounded border border-line object-cover" />}</div>}
          {upload.isError && <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-xs text-danger"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{upload.error.message}</p>}
          {result && <section aria-live="polite" className="space-y-3 rounded-md border border-line bg-slate-50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Bản nháp OCR · cần duyệt thủ công</h3><span className="rounded-full bg-warning-soft px-2.5 py-1 text-[10px] font-semibold text-warning">DRAFT</span></div><p className="text-xs leading-5 text-muted">{result.draft.note}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-white p-3 text-xs text-ink">{JSON.stringify(result.draft.extracted, null, 2)}</pre></section>}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 text-xs font-medium">Đóng</button>
          <button type="button" disabled={!file || upload.isPending} onClick={() => upload.mutate()} className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">{upload.isPending ? <><LoaderCircle size={14} className="animate-spin" />Đang đọc ảnh…</> : result ? 'Đọc lại ảnh' : 'Tạo nháp OCR'}</button>
        </footer>
      </section>
    </div>
  );
}
