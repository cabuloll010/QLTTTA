import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, ReactNode, TableHTMLAttributes } from 'react';
import { X } from 'lucide-react';

const buttonStyles = {
  primary: 'bg-brand text-white hover:bg-brand-strong shadow-sm',
  secondary: 'border border-line bg-white text-ink hover:bg-slate-50',
  subtle: 'text-muted hover:bg-slate-100 hover:text-ink',
  danger: 'bg-danger text-white hover:bg-red-800',
} as const;
export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyles }) {
  return <button {...props} className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50 ${buttonStyles[variant]} ${className}`} />;
}
export function Card({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`rounded-[var(--radius-panel)] border border-line bg-white shadow-[var(--shadow-panel)] ${className}`} />;
}
export function Badge({ tone = 'neutral', className = '', children }: { tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand'; className?: string; children: ReactNode }) {
  const tones = { neutral: 'bg-slate-100 text-slate-700', success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', danger: 'bg-danger-soft text-danger', brand: 'bg-blue-50 text-brand' };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none ${tones[tone]} ${className}`}>{children}</span>;
}
export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`ui-control h-10 w-full px-3 text-sm text-ink outline-none placeholder:text-slate-400 ${className}`} />;
}
export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`ui-control h-10 w-full px-3 text-sm text-ink outline-none ${className}`} />;
}
export function Table({ className = '', ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return <table {...props} className={`w-full border-collapse text-left text-sm ${className}`} />;
}
export function Modal({ title, open, onClose, children, className = '' }: { title: string; open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  if (!open) return null;
  return <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/35 px-4 py-8" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className={`w-full max-w-xl overflow-hidden rounded-[var(--radius-panel)] border border-line bg-white shadow-[var(--shadow-float)] ${className}`}><header className="flex items-center justify-between border-b border-line px-5 py-4"><h2 className="font-display text-base font-bold">{title}</h2><button type="button" aria-label="Đóng" onClick={onClose} className="rounded-lg p-2 text-muted transition hover:bg-slate-100"><X size={17}/></button></header><div className="p-5">{children}</div></section></div>;
}
