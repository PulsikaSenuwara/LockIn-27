import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  FileArchive,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { SUBJECT_MAP } from '../data/syllabus';
import {
  getLatestPaperAttemptMap,
  isWiwaranaAllowedForSubject,
} from '../lib/paperPacks';
import {
  deleteAdminPaperPack,
  uploadAdminPaperPackZip,
  type AdminUploadProgress,
} from '../lib/supabase';
import { formatMinutesHuman } from '../lib/time';
import type { PaperAttempt, PaperPack, SubjectId } from '../types/lockin';

interface PastPaperLibraryProps {
  subject: SubjectId;
  packs: readonly PaperPack[];
  loading: boolean;
  attempts: readonly PaperAttempt[];
  isAdmin: boolean;
  userId: string | null;
  supabaseConfigured: boolean;
  isAuthenticated: boolean;
  onStartPaper: (pack: PaperPack, sourceEl: Element | null) => void;
  onReviewPaper: (pack: PaperPack, attempt: PaperAttempt, sourceEl: Element | null) => void;
  onPacksChanged: () => void;
}

/**
 * Clean monochrome year-grouped Past Papers library for a single subject.
 * - Strictly hides ALL upload/import/delete controls from non-admin users.
 * - Strictly gates ALL Wiwarana labels, counts, and upload hints behind `subject === 'physics'`.
 * - Never injects fake demo papers.
 */
export function PastPaperLibrary({
  subject,
  packs,
  loading,
  attempts,
  isAdmin,
  userId,
  supabaseConfigured,
  isAuthenticated,
  onStartPaper,
  onReviewPaper,
  onPacksChanged,
}: PastPaperLibraryProps) {
  const meta = SUBJECT_MAP[subject];
  const allowWiwarana = isWiwaranaAllowedForSubject(subject);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<AdminUploadProgress | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const subjectPacks = useMemo(
    () =>
      packs
        .filter((p) => p.subject === subject)
        .sort((a, b) => b.year - a.year),
    [packs, subject],
  );

  const latestAttemptByPaperId = useMemo(
    () => getLatestPaperAttemptMap(attempts.filter((a) => a.subject === subject)),
    [attempts, subject],
  );

  const handleAdminFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin || !userId) return;

    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    setUploadProgress({ stage: 'validating', completed: 0, total: 1 });

    const res = await uploadAdminPaperPackZip({
      file,
      userId,
      expectedSubject: subject,
      onProgress: setUploadProgress,
    });

    setUploading(false);
    setUploadProgress(null);

    if ('error' in res) {
      setUploadError(res.error);
      return;
    }

    const warningSuffix = res.warnings.length > 0 ? ` (${res.warnings[0]})` : '';
    setUploadNotice(
      `Published ${meta.name} ${res.pack.year} · ${res.pack.totalQuestions} questions${warningSuffix}`,
    );
    onPacksChanged();
  };

  const handleAdminDelete = async (pack: PaperPack) => {
    if (!isAdmin) return;
    setDeletingId(pack.id);
    setUploadError(null);
    const res = await deleteAdminPaperPack(pack);
    setDeletingId(null);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setUploadError(res.error);
      return;
    }
    setUploadNotice(`Deleted ${meta.name} ${pack.year} pack.`);
    onPacksChanged();
  };

  const uploadStatusLabel = useMemo(() => {
    if (!uploadProgress) return '';
    if (uploadProgress.stage === 'validating') return 'Validating ZIP archive...';
    if (uploadProgress.stage === 'saving') return 'Saving pack metadata...';
    return `Uploading images (${uploadProgress.completed}/${uploadProgress.total})...`;
  }, [uploadProgress]);

  return (
    <div className="space-y-4" data-testid={`past-paper-library-${subject}`}>
      {/* STRICT ADMIN-ONLY ZIP UPLOADER — never rendered in DOM for non-admins */}
      {isAdmin && userId && (
        <div
          data-testid="admin-pack-upload-panel"
          className="rounded-2xl border border-white/14 bg-white/[0.03] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FileArchive className="h-4 w-4 text-white/80" />
                <h3 className="text-sm font-semibold text-white">
                  Admin Pack Upload · {meta.name}
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Upload{' '}
                <span className="font-mono text-white/90">
                  lockin27-{subject}-&lt;year&gt;.zip
                </span>{' '}
                containing <span className="font-mono">questions/q01–q50.webp</span>
                {allowWiwarana ? (
                  <>
                    , optional <span className="font-mono">answers.json</span>, and optional{' '}
                    <span className="font-mono">wiwarana/w01–w50.webp</span>.
                  </>
                ) : (
                  <>
                    {' '}
                    and optional <span className="font-mono">answers.json</span>.
                  </>
                )}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={handleAdminFileSelect}
                className="hidden"
                aria-label={`Upload ${meta.name} paper pack ZIP`}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? 'Uploading...' : 'Upload ZIP Pack'}</span>
              </button>
            </div>
          </div>

          {uploading && uploadStatusLabel && (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs text-[#E4E4E7] tabular-nums">{uploadStatusLabel}</p>
              {uploadProgress && uploadProgress.total > 0 && (
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-white transition-[width] duration-150"
                    style={{
                      width: `${Math.round((uploadProgress.completed / uploadProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {uploadError && (
            <p role="alert" className="mt-3 text-xs text-white/90">
              {uploadError}
            </p>
          )}
          {uploadNotice && (
            <p role="status" className="mt-3 text-xs text-[#D4D4D8]">
              {uploadNotice}
            </p>
          )}
        </div>
      )}

      {/* Paper Packs List */}
      {loading ? (
        <div className="space-y-2.5 py-2" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-16 w-full animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]"
            />
          ))}
        </div>
      ) : subjectPacks.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-10 text-center">
          <p className="text-sm font-medium text-white">
            No {meta.name} past papers available yet
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#71717A]">
            {!supabaseConfigured
              ? 'Past paper image packs appear here once cloud storage is configured.'
              : !isAuthenticated
                ? `Sign in to access published ${meta.name} Past Paper MCQ packs.`
                : isAdmin
                  ? `Upload a lockin27-${subject}-<year>.zip archive above to publish the first paper pack.`
                  : `Published ${meta.name} G.C.E. A/L Paper I image packs will appear here automatically.`}
          </p>
          {supabaseConfigured && isAuthenticated && (
            <button
              type="button"
              onClick={onPacksChanged}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Refresh</span>
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-white/[0.07]">
          {subjectPacks.map((pack) => {
            const latestAttempt = latestAttemptByPaperId.get(pack.id) ?? null;
            const wiwaranaCount = allowWiwarana ? Object.keys(pack.wiwaranaPaths).length : 0;
            const confirmingDelete = confirmDeleteId === pack.id;
            const isDeleting = deletingId === pack.id;

            return (
              <div
                key={pack.id}
                data-testid={`paper-pack-row-${pack.id}`}
                className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-2 last:pb-1"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-base font-bold tracking-tight text-white tabular-nums">
                      {pack.year}
                    </span>
                    <span className="text-sm font-medium text-[#E4E4E7]">
                      {meta.name} Paper I (MCQ)
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#A1A1AA] tabular-nums">
                    <span>{pack.totalQuestions} Questions</span>
                    <span className="text-[#52525B]" aria-hidden="true">
                      ·
                    </span>
                    <span>{pack.hasAnswers ? 'Answer Key Ready' : 'Ungraded Practice'}</span>
                    {allowWiwarana && pack.hasWiwarana && (
                      <>
                        <span className="text-[#52525B]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-white/90">
                          Wiwarana ({wiwaranaCount})
                        </span>
                      </>
                    )}
                    {latestAttempt && (
                      <>
                        <span className="text-[#52525B]" aria-hidden="true">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 text-white/90">
                          <CheckCircle2 className="h-3 w-3" />
                          {latestAttempt.graded &&
                          latestAttempt.score !== null &&
                          latestAttempt.maxScore !== null
                            ? `Last: ${latestAttempt.score}/${latestAttempt.maxScore} (${latestAttempt.accuracyPercent ?? 0}%)`
                            : `Completed · ${formatMinutesHuman(latestAttempt.durationSeconds / 60)}`}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {latestAttempt && (
                    <button
                      type="button"
                      onClick={(e) => onReviewPaper(pack, latestAttempt, e.currentTarget)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.04] px-3.5 text-xs font-medium text-[#E4E4E7] transition-colors duration-[180ms] hover:border-white/30 hover:bg-white/[0.09] hover:text-white"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Review</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => onStartPaper(pack, e.currentTarget)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>{latestAttempt ? 'Retake' : 'Start Paper'}</span>
                  </button>

                  {isAdmin && (
                    confirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleAdminDelete(pack)}
                          className="inline-flex h-9 items-center rounded-full border border-white/40 bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                        >
                          {isDeleting ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex h-9 items-center rounded-full border border-white/12 px-2.5 text-xs text-[#A1A1AA] hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(pack.id)}
                        aria-label={`Delete ${meta.name} ${pack.year} paper pack`}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-[#71717A] transition-colors duration-[180ms] hover:border-white/25 hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
