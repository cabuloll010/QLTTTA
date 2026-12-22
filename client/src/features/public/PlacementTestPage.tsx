import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Headphones,
  ListChecks,
  RefreshCw,
  RotateCw,
  Send,
} from 'lucide-react';
import { ApiError, apiFetch } from '../../lib/api';

type PlacementQuestion = {
  id: string;
  orderNo: number;
  points: number;
  skill: string;
  level: string;
  difficulty: number;
  prompt: string;
  audioUrl: string | null;
  options: string[];
};

type PlacementExam = {
  id: string;
  title: string;
  durationMinutes: number;
  totalQuestions: number;
  skills: Array<{ skill: string; label: string; count: number }>;
  questions: PlacementQuestion[];
};

type SkillScore = {
  skill: string;
  label: string;
  correct: number;
  total: number;
  percent: number;
  score: number;
};

type PlacementResult = {
  id: string;
  examId: string;
  examTitle: string;
  submittedAt: string;
  totalScore: number;
  maxScore: number;
  correctCount: number;
  totalQuestions: number;
  recommendedLevel: string;
  recommendedLevelLabel: string;
  skillScores: SkillScore[];
};

type CandidateForm = { fullName: string; phone: string; email: string };
type FieldErrors = Partial<Record<keyof CandidateForm, string>>;
type Phase = 'intro' | 'taking' | 'result';

const PHONE_RE = /^(?:0[0-9]{9}|\+84[0-9]{9})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SKILL_LABELS: Record<string, string> = {
  LISTENING: 'Nghe hiểu',
  READING: 'Đọc hiểu',
  GRAMMAR: 'Ngữ pháp',
  VOCAB: 'Từ vựng',
};

function skillLabel(skill: string): string {
  return SKILL_LABELS[skill] ?? skill;
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function validateCandidate(form: CandidateForm): FieldErrors {
  const errors: FieldErrors = {};
  if (form.fullName.trim().length < 2) errors.fullName = 'Vui lòng nhập họ tên (ít nhất 2 ký tự).';
  if (!PHONE_RE.test(form.phone.trim())) errors.phone = 'Số điện thoại Việt Nam không hợp lệ.';
  if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) errors.email = 'Email không hợp lệ.';
  return errors;
}

export default function PlacementTestPage() {
  const [phase, setPhase] = useState<Phase>('intro');
  const [candidate, setCandidate] = useState<CandidateForm>({ fullName: '', phone: '', email: '' });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [result, setResult] = useState<PlacementResult | null>(null);
  const submittingRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const answersRef = useRef<Record<string, string>>({});
  answersRef.current = answers;

  const examQuery = useQuery({
    queryKey: ['public', 'placement-test'],
    queryFn: async () => {
      const response = await apiFetch<{ exam: PlacementExam }>('/api/public/placement-test', {
        skipAuth: true,
        retryOnUnauthorized: false,
      });
      return response.data.exam;
    },
    retry: 1,
  });
  const exam = examQuery.data;

  const submitMutation = useMutation({
    mutationFn: async (payload: {
      examId: string;
      candidateName: string;
      candidatePhone: string;
      candidateEmail?: string;
      answers: Array<{ questionId: string; answer: string }>;
    }) => {
      const response = await apiFetch<{ result: PlacementResult }>('/api/public/placement-test/attempts', {
        method: 'POST',
        skipAuth: true,
        retryOnUnauthorized: false,
        body: payload,
      });
      return response.data.result;
    },
    onSuccess: (nextResult) => {
      setResult(nextResult);
      setPhase('result');
    },
  });

  useEffect(() => {
    if (phase !== 'taking') return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((previous) => (previous <= 1 ? 0 : previous - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const submitCurrent = useCallback(
    (auto: boolean) => {
      if (!exam || submittingRef.current) return;
      const answerList = exam.questions
        .map((question) => ({ questionId: question.id, answer: answersRef.current[question.id] }))
        .filter((entry): entry is { questionId: string; answer: string } => typeof entry.answer === 'string' && entry.answer.length > 0);
      submittingRef.current = true;
      setTimedOut(auto);
      submitMutation.mutate(
        {
          examId: exam.id,
          candidateName: candidate.fullName.trim(),
          candidatePhone: candidate.phone.trim(),
          ...(candidate.email.trim() ? { candidateEmail: candidate.email.trim() } : {}),
          answers: answerList,
        },
        {
          onSettled: () => {
            submittingRef.current = false;
          },
        },
      );
    },
    [candidate, exam, submitMutation],
  );

  useEffect(() => {
    if (phase !== 'taking' || remainingSeconds > 0 || autoSubmittedRef.current) return;
    autoSubmittedRef.current = true;
    submitCurrent(true);
  }, [phase, remainingSeconds, submitCurrent]);

  const startTest = () => {
    if (!exam) return;
    const errors = validateCandidate(candidate);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    submitMutation.reset();
    submittingRef.current = false;
    autoSubmittedRef.current = false;
    setAnswers({});
    setResult(null);
    setTimedOut(false);
    setCurrentIndex(0);
    setRemainingSeconds(exam.durationMinutes * 60);
    setPhase('taking');
  };

  const handleStart = (event: FormEvent) => {
    event.preventDefault();
    startTest();
  };

  const resetTest = () => {
    submitMutation.reset();
    submittingRef.current = false;
    autoSubmittedRef.current = false;
    setPhase('intro');
    setResult(null);
    setAnswers({});
    setTimedOut(false);
    setCurrentIndex(0);
    setRemainingSeconds(0);
  };

  const selectOption = (questionId: string, option: string) => {
    setAnswers((previous) => ({ ...previous, [questionId]: option }));
  };

  const examErrorMessage =
    examQuery.error instanceof ApiError
      ? examQuery.error.message
      : 'Không thể tải bài kiểm tra xếp lớp. Vui lòng thử lại.';
  const submitErrorMessage =
    submitMutation.error instanceof ApiError
      ? submitMutation.error.message
      : submitMutation.error
        ? 'Chưa nộp được bài kiểm tra. Vui lòng kiểm tra kết nối và thử lại.'
        : '';

  if (phase === 'taking' && exam) {
    const question = exam.questions[currentIndex];
    const selected = answers[question.id];
    const answeredCount = exam.questions.filter((item) => Boolean(answers[item.id])).length;
    const missingCount = exam.questions.length - answeredCount;
    const allAnswered = missingCount === 0;
    const canSubmit = !submitMutation.isPending && (allAnswered || remainingSeconds === 0);
    const isLastQuestion = currentIndex === exam.questions.length - 1;
    const timeWarning = remainingSeconds <= 120;

    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-accent">Bài kiểm tra xếp lớp</p>
            <h1 className="mt-1 text-lg font-semibold tracking-tight">{exam.title}</h1>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="tabular-nums text-muted">Câu {currentIndex + 1}/{exam.totalQuestions}</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium tabular-nums ${
                timeWarning ? 'border-danger bg-danger-soft text-danger' : 'border-line bg-canvas text-ink'
              }`}
              aria-label="Thời gian còn lại"
            >
              <Clock3 size={16} strokeWidth={1.75} />
              {formatTime(remainingSeconds)}
            </span>
          </div>
        </div>

        {remainingSeconds === 0 && submitMutation.isPending && (
          <div role="status" className="mt-4 rounded-lg border border-warning bg-warning-soft p-3 text-sm text-warning">
            Hết giờ làm bài. Hệ thống đang tự động nộp bài của bạn.
          </div>
        )}

        {submitMutation.isError && (
          <div role="alert" className="mt-4 flex flex-col gap-2 rounded-lg border border-danger bg-danger-soft p-4 text-sm text-danger sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-2">
              <AlertCircle size={17} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span>{submitErrorMessage}</span>
            </span>
            <button
              type="button"
              onClick={() => submitCurrent(false)}
              disabled={submitMutation.isPending}
              className="inline-flex items-center gap-1.5 self-start font-semibold underline disabled:opacity-60 sm:self-auto"
            >
              <RotateCw size={14} strokeWidth={1.75} />Thử nộp lại
            </button>
          </div>
        )}

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_250px]">
          <section className="rounded-lg border border-line bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-line bg-canvas px-2 py-0.5 text-xs font-medium text-muted">Câu {currentIndex + 1}</span>
              <span className="rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-accent">{skillLabel(question.skill)}</span>
              <span className="text-xs text-muted">Trình độ {question.level}</span>
            </div>

            {question.audioUrl && (
              <div className="mt-4 rounded-lg border border-line bg-canvas p-3.5">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Headphones size={17} strokeWidth={1.75} />Phần nghe
                </p>
                <p className="mt-1 text-xs leading-5 text-muted">Nhấn nút phát để nghe đoạn hội thoại, sau đó chọn đáp án đúng.</p>
                <audio controls preload="metadata" src={question.audioUrl} className="mt-3 w-full" aria-label="Đoạn audio bài nghe" />
              </div>
            )}

            <p className="mt-4 whitespace-pre-line text-base font-medium leading-7 text-ink">{question.prompt}</p>

            <div className="mt-5 grid gap-2.5" role="radiogroup" aria-label={`Đáp án câu ${currentIndex + 1}`}>
              {question.options.map((option, optionIndex) => {
                const checked = selected === option;
                return (
                  <label
                    key={option}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 text-sm transition-colors ${
                      checked ? 'border-brand bg-canvas font-medium' : 'border-line bg-white hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`question-${question.id}`}
                      value={option}
                      checked={checked}
                      onChange={() => selectOption(question.id, option)}
                      className="mt-0.5 h-4 w-4 accent-[#1e3a8a]"
                    />
                    <span className="min-w-0 break-words leading-6">
                      <span className="mr-1.5 font-semibold text-muted">{String.fromCharCode(65 + optionIndex)}.</span>
                      {option}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}
                disabled={currentIndex === 0}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink hover:bg-slate-50 disabled:opacity-50"
              >
                <ArrowLeft size={16} strokeWidth={1.75} />Câu trước
              </button>
              {isLastQuestion ? (
                <button
                  type="button"
                  onClick={() => submitCurrent(false)}
                  disabled={!canSubmit}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                >
                  {submitMutation.isPending ? 'Đang chấm bài…' : 'Nộp bài'}
                  {!submitMutation.isPending && <Send size={16} strokeWidth={1.75} />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((index) => Math.min(exam.questions.length - 1, index + 1))}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900"
                >
                  Câu tiếp theo<ArrowRight size={16} strokeWidth={1.75} />
                </button>
              )}
            </div>
            {isLastQuestion && !allAnswered && remainingSeconds > 0 && (
              <p className="mt-3 text-xs text-warning">Bạn còn {missingCount} câu chưa trả lời. Vui lòng hoàn tất trước khi nộp bài.</p>
            )}
          </section>

          <aside className="h-fit rounded-lg border border-line bg-white p-4 lg:sticky lg:top-5">
            <div className="flex items-center gap-2">
              <ListChecks size={17} strokeWidth={1.75} className="text-accent" />
              <h2 className="text-sm font-semibold">Bảng câu hỏi</h2>
            </div>
            <p className="mt-1 text-xs text-muted tabular-nums">
              Đã trả lời {answeredCount}/{exam.totalQuestions} câu
            </p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {exam.questions.map((item, index) => {
                const isCurrent = index === currentIndex;
                const isAnswered = Boolean(answers[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrentIndex(index)}
                    aria-label={`Câu ${index + 1}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    className={`h-9 rounded-md border text-sm font-medium tabular-nums ${
                      isCurrent
                        ? 'border-brand bg-brand text-white'
                        : isAnswered
                          ? 'border-success bg-success-soft text-success'
                          : 'border-line bg-white text-muted hover:bg-slate-50'
                    }`}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">Câu đã trả lời có nền xanh. Bạn có thể quay lại chỉnh đáp án trước khi nộp.</p>
            {!isLastQuestion && (
              <p className="mt-3 rounded-md border border-line bg-canvas p-2.5 text-xs leading-5 text-muted">
                Hoàn tất cả {exam.totalQuestions} câu rồi bấm “Nộp bài” ở câu cuối.
              </p>
            )}
          </aside>
        </div>
      </main>
    );
  }

  if (phase === 'result' && result) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Kết quả kiểm tra</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Hoàn thành bài kiểm tra xếp lớp</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Kết quả bên dưới được chấm tự động ngay sau khi nộp bài và chỉ áp dụng cho lượt làm bài này.
        </p>

        {timedOut && (
          <div role="status" className="mt-4 rounded-lg border border-warning bg-warning-soft p-3 text-sm text-warning">
            Hết giờ làm bài — hệ thống đã tự động nộp bài của bạn.
          </div>
        )}

        <section className="mt-6 rounded-lg border border-line bg-white p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-sm text-muted">
                <CheckCircle2 size={17} strokeWidth={1.75} className="text-success" />
                Điểm tổng hợp
              </p>
              <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">
                {result.totalScore.toFixed(2)}
                <span className="text-lg font-normal text-muted">/{result.maxScore}</span>
              </p>
              <p className="mt-2 text-sm text-muted tabular-nums">
                Đúng {result.correctCount}/{result.totalQuestions} câu
              </p>
            </div>
            <div className="rounded-lg border border-line bg-canvas px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Trình độ gợi ý</p>
              <p className="mt-1 text-lg font-semibold text-accent">{result.recommendedLevelLabel}</p>
            </div>
          </div>

          <div className="mt-6 border-t border-line pt-5">
            <h2 className="text-base font-semibold">Điểm theo từng kỹ năng</h2>
            <div className="mt-4 space-y-4">
              {result.skillScores.map((skill) => (
                <div key={skill.skill}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{skill.label || skillLabel(skill.skill)}</span>
                    <span className="tabular-nums text-muted">
                      {skill.correct}/{skill.total} câu · {skill.score.toFixed(2)}/10
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-md bg-slate-100">
                    <div className="h-2 rounded-md bg-brand" style={{ width: `${Math.min(100, Math.max(0, skill.percent))}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-5 rounded-md border border-line bg-canvas p-3 text-sm leading-6 text-muted">
            Kết quả đã được lưu cho lượt làm bài này. Tư vấn viên Meridian English sẽ liên hệ để gợi ý lộ trình và lớp học phù hợp.
          </p>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/#dang-ky"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900"
            >
              Đăng ký tư vấn<ArrowRight size={16} strokeWidth={1.75} />
            </Link>
            <button
              type="button"
              onClick={resetTest}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink hover:bg-slate-50"
            >
              <RefreshCw size={16} strokeWidth={1.75} />Làm bài khác
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
      <div className="max-w-2xl">
        <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700">Tuyển sinh công khai · Miễn phí</p>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.03em] text-ink sm:text-4xl">Bài kiểm tra xếp lớp đầu vào</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Làm bài trắc nghiệm ngắn có phần nghe để biết trình độ hiện tại. Kết quả được chấm tự động ngay sau khi nộp
          và chuyển tới tư vấn viên để gợi ý lộ trình phù hợp.
        </p>
      </div>

      {examQuery.isLoading && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2" aria-label="Đang tải bài kiểm tra">
          {[1, 2].map((item) => (
            <div key={item} className="h-72 animate-pulse rounded-lg border border-line bg-white" />
          ))}
        </div>
      )}

      {examQuery.isError && (
        <div role="alert" className="mt-8 rounded-lg border border-danger bg-danger-soft p-5 text-sm text-danger">
          <div className="flex items-start gap-2">
            <AlertCircle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Không thể tải bài kiểm tra xếp lớp.</p>
              <p className="mt-1">{examErrorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void examQuery.refetch()}
            className="mt-3 inline-flex items-center gap-1.5 font-semibold underline"
          >
            <RotateCw size={14} strokeWidth={1.75} />Thử lại
          </button>
        </div>
      )}

      {exam && (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.05fr]">
          <section className="rounded-[20px] border border-line bg-white p-5 shadow-[var(--shadow-panel)] sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-accent">Thông tin bài thi</p>
            <h2 className="mt-2 text-lg font-semibold tracking-tight">{exam.title}</h2>

            <dl className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-line bg-canvas p-3">
                <dt className="flex items-center gap-1.5 text-xs text-muted">
                  <Clock3 size={14} strokeWidth={1.75} />Thời gian làm bài
                </dt>
                <dd className="mt-1 text-base font-semibold tabular-nums">{exam.durationMinutes} phút</dd>
              </div>
              <div className="rounded-lg border border-line bg-canvas p-3">
                <dt className="flex items-center gap-1.5 text-xs text-muted">
                  <ListChecks size={14} strokeWidth={1.75} />Số câu hỏi
                </dt>
                <dd className="mt-1 text-base font-semibold tabular-nums">{exam.totalQuestions} câu</dd>
              </div>
            </dl>

            <div className="mt-5">
              <h3 className="text-sm font-semibold">Cấu trúc bài kiểm tra</h3>
              <ul className="mt-2.5 space-y-2">
                {exam.skills.map((skill) => (
                  <li key={skill.skill} className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">
                      {skill.skill === 'LISTENING' ? (
                        <Headphones size={16} strokeWidth={1.75} className="text-accent" />
                      ) : (
                        <CheckCircle2 size={16} strokeWidth={1.75} className="text-muted" />
                      )}
                      {skill.label || skillLabel(skill.skill)}
                    </span>
                    <span className="text-xs text-muted tabular-nums">{skill.count} câu</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 rounded-lg border border-line bg-canvas p-4 text-sm leading-6 text-muted">
              <p className="font-medium text-ink">Lưu ý khi làm bài</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Phần nghe dùng audio ngay trên trang; bạn nên bật âm lượng hoặc dùng tai nghe.</li>
                <li>Mỗi câu chỉ chọn một đáp án, có thể quay lại chỉnh trước khi nộp.</li>
                <li>Hết giờ hệ thống sẽ tự động nộp bài đang làm.</li>
              </ul>
            </div>
          </section>

          <section className="rounded-[20px] border border-line bg-white p-5 shadow-[var(--shadow-panel)] sm:p-6">
            <p className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-brand">Bắt đầu</p>
            <h2 className="mt-2 text-lg font-semibold tracking-tight">Thông tin người làm bài</h2>
            <p className="mt-1 text-sm text-muted">
              Chỉ cần họ tên và số điện thoại để lưu kết quả và để tư vấn viên liên hệ.
            </p>

            <form onSubmit={handleStart} noValidate className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">
                Họ và tên
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={candidate.fullName}
                  onChange={(event) => {
                    setCandidate({ ...candidate, fullName: event.target.value });
                    if (fieldErrors.fullName) setFieldErrors({ ...fieldErrors, fullName: undefined });
                  }}
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  aria-describedby={fieldErrors.fullName ? 'placement-fullname-error' : undefined}
                  className="ui-control min-h-11 px-3 py-2.5 font-normal outline-none"
                  autoComplete="name"
                  placeholder="Nguyễn Minh Anh"
                />
                {fieldErrors.fullName && (
                  <span id="placement-fullname-error" role="alert" className="text-xs font-normal text-danger">
                    {fieldErrors.fullName}
                  </span>
                )}
              </label>

              <label className="grid gap-1.5 text-sm font-medium">
                Số điện thoại
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  maxLength={12}
                  value={candidate.phone}
                  onChange={(event) => {
                    setCandidate({ ...candidate, phone: event.target.value });
                    if (fieldErrors.phone) setFieldErrors({ ...fieldErrors, phone: undefined });
                  }}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'placement-phone-error' : undefined}
                  className="ui-control min-h-11 px-3 py-2.5 font-normal outline-none"
                  autoComplete="tel"
                  placeholder="0901234567"
                />
                {fieldErrors.phone && (
                  <span id="placement-phone-error" role="alert" className="text-xs font-normal text-danger">
                    {fieldErrors.phone}
                  </span>
                )}
              </label>

              <label className="grid gap-1.5 text-sm font-medium">
                Email (không bắt buộc)
                <input
                  type="email"
                  maxLength={254}
                  value={candidate.email}
                  onChange={(event) => {
                    setCandidate({ ...candidate, email: event.target.value });
                    if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: undefined });
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'placement-email-error' : undefined}
                  className="ui-control min-h-11 px-3 py-2.5 font-normal outline-none"
                  autoComplete="email"
                  placeholder="ban@example.com"
                />
                {fieldErrors.email && (
                  <span id="placement-email-error" role="alert" className="text-xs font-normal text-danger">
                    {fieldErrors.email}
                  </span>
                )}
              </label>

              <button
                type="submit"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-strong sm:col-span-2"
              >
                Bắt đầu làm bài<ArrowRight size={16} strokeWidth={1.75} />
              </button>
              <p className="text-xs leading-5 text-muted sm:col-span-2">
                Bằng việc bắt đầu, bạn đồng ý để Meridian English lưu kết quả bài kiểm tra và liên hệ tư vấn.
              </p>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
