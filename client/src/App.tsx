import { Link, Navigate, Route, Routes } from 'react-router-dom';

function HomePage() {
  return (
    <main className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <span className="text-base font-semibold tracking-tight text-brand">
            Meridian English
          </span>
          <Link
            to="/login"
            className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white"
          >
            Đăng nhập
          </Link>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-4 py-16">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">
          Trung tâm Anh ngữ đa chi nhánh · TP.HCM
        </p>
        <h1 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight text-ink">
          Hệ thống quản lý tuyển sinh, vận hành và học vụ Meridian English
        </h1>
        <p className="mt-4 max-w-xl text-muted">
          Cơ sở Thủ Đức, Bình Thạnh và Tân Phú vận hành trên một nền tảng thống
          nhất: CRM tuyển sinh, xếp lịch chống trùng, học vụ và tài chính.
        </p>
      </section>
    </main>
  );
}

function PlaceholderPage({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-2 text-muted">Phân hệ sẽ được hoàn thiện ở các lát dọc tiếp theo.</p>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<PlaceholderPage title="Đăng nhập" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
