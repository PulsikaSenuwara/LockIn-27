import { ArrowLeft, Settings } from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { PastPaperLibrary } from './PastPaperLibrary';
import { SUBJECT_LIST, SUBJECT_MAP } from '../data/syllabus';
import { isWiwaranaAllowedForSubject } from '../lib/paperPacks';
import type { PaperAttempt, PaperPack, SubjectId } from '../types/lockin';

interface PastPapersHubProps {
  subject: SubjectId;
  packs: readonly PaperPack[];
  loading: boolean;
  attempts: readonly PaperAttempt[];
  isAdmin: boolean;
  userId: string | null;
  supabaseConfigured: boolean;
  isAuthenticated: boolean;
  onChangeSubject: (subject: SubjectId) => void;
  onBack: (sourceEl: Element | null) => void;
  onOpenSettings: () => void;
  onStartPaper: (pack: PaperPack, sourceEl: Element | null) => void;
  onReviewPaper: (pack: PaperPack, attempt: PaperAttempt, sourceEl: Element | null) => void;
  onRefreshPacks: () => void;
}

/**
 * Dedicated Past Papers MCQ Hub reached via button-origin sweep from any Subject page.
 * Pure monochrome matte-obsidian layout, year-grouped Past Papers library,
 * and strictly Physics-only Wiwarana copy.
 */
export function PastPapersHub({
  subject,
  packs,
  loading,
  attempts,
  isAdmin,
  userId,
  supabaseConfigured,
  isAuthenticated,
  onChangeSubject,
  onBack,
  onOpenSettings,
  onStartPaper,
  onReviewPaper,
  onRefreshPacks,
}: PastPapersHubProps) {
  const meta = SUBJECT_MAP[subject];
  const allowWiwarana = isWiwaranaAllowedForSubject(subject);

  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-16 pt-6 sm:px-8 sm:pt-8">
      <header className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={(e) => onBack(e.currentTarget)}
          className="obsidian-glass-interactive inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{meta.name}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          title="Settings"
          className="obsidian-glass-interactive inline-flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white shrink-0"
        >
          <Settings className="h-[17px] w-[17px]" />
        </button>
      </header>

      <section className="mx-auto mt-10 flex w-full max-w-3xl flex-col items-center text-center sm:mt-12">
        <h1 className="text-[clamp(2.25rem,5.5vw,3.5rem)] font-extrabold leading-none tracking-[-0.045em] text-white">
          Past Papers
        </h1>
        <p className="mt-3 text-xs font-medium tracking-[0.04em] text-[#A1A1AA]">
          {allowWiwarana
            ? 'G.C.E. A/L Paper I Image Packs · Physics Wiwarana'
            : `G.C.E. A/L ${meta.name} Paper I Image Packs`}
        </p>

        <div className="mt-6">
          <MonochromeTabs
            aria-label="Past papers subject"
            value={subject}
            onValueChange={(v) => onChangeSubject(v as SubjectId)}
            size="sm"
            options={SUBJECT_LIST.map((s) => ({ value: s.id, label: s.name }))}
          />
        </div>
      </section>

      <section
        aria-label={`${meta.name} past papers`}
        className="obsidian-glass mt-10 rounded-[28px] p-5 sm:p-7"
      >
        <PastPaperLibrary
          subject={subject}
          packs={packs}
          loading={loading}
          attempts={attempts}
          isAdmin={isAdmin}
          userId={userId}
          supabaseConfigured={supabaseConfigured}
          isAuthenticated={isAuthenticated}
          onStartPaper={onStartPaper}
          onReviewPaper={onReviewPaper}
          onPacksChanged={onRefreshPacks}
        />
      </section>
    </main>
  );
}
