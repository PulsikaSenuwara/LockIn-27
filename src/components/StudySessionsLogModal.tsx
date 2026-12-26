import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, Plus, Trash2, X } from 'lucide-react';
import { SUBJECT_LIST, SUBJECT_MAP } from '../data/syllabus';
import {
  formatSessionCompactDate,
  getSessionColomboDateKey,
  getStudySessionSourceLabel,
  groupSessionsByColomboDay,
  resolveStudySessionSource,
  validateAndBuildManualSession,
  type SessionFilterSubject,
} from '../lib/studySessionsLog';
import { formatMinutesHuman, getColomboDateKey } from '../lib/time';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type { StudySession, StudySessionSource, SubjectId } from '../types/lockin';

interface StudySessionsLogModalProps {
  open: boolean;
  initialSubject?: SessionFilterSubject;
  initialShowAddForm?: boolean;
  sessions: readonly StudySession[];
  loadingCloud?: boolean;
  onClose: () => void;
  onAddManualSession: (session: StudySession) => void;
  onDeleteSession: (sessionId: string) => void;
}

const SOURCE_BADGE_STYLE: Record<StudySessionSource, string> = {
  study: 'border-white/14 bg-white/[0.04] text-[#D4D4D8]',
  mcq: 'border-white/22 bg-white/[0.08] text-white',
  manual: 'border-white/18 bg-white/[0.06] text-[#E4E4E7]',
};

export function StudySessionsLogModal({
  open,
  initialSubject = 'all',
  initialShowAddForm = false,
  sessions,
  loadingCloud = false,
  onClose,
  onAddManualSession,
  onDeleteSession,
}: StudySessionsLogModalProps) {
  const [filterSubject, setFilterSubject] = useState<SessionFilterSubject>(initialSubject);
  const [showAddForm, setShowAddForm] = useState(initialShowAddForm);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Manual add form state
  const todayColomboKey = getColomboDateKey();
  const [formSubject, setFormSubject] = useState<SubjectId>(
    initialSubject === 'all' ? 'biology' : initialSubject,
  );
  const [formDateKey, setFormDateKey] = useState<string>(todayColomboKey);
  const [formHours, setFormHours] = useState<string>('1');
  const [formMinutes, setFormMinutes] = useState<string>('0');
  const [formNote, setFormNote] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  // Sync defaults each time modal opens
  useEffect(() => {
    if (!open) return;
    const nextFilter = initialSubject ?? 'all';
    setFilterSubject(nextFilter);
    setShowAddForm(initialShowAddForm);
    setConfirmDeleteId(null);
    setFormSubject(nextFilter === 'all' ? 'biology' : nextFilter);
    setFormDateKey(getColomboDateKey());
    setFormHours('1');
    setFormMinutes('0');
    setFormNote('');
    setFormError(null);
  }, [open, initialSubject, initialShowAddForm]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const dayGroups = useMemo(
    () => groupSessionsByColomboDay(sessions, filterSubject),
    [sessions, filterSubject],
  );

  const filteredSummary = useMemo(() => {
    let count = 0;
    let totalMinutes = 0;
    for (const g of dayGroups) {
      count += g.sessions.length;
      totalMinutes += g.totalMinutes;
    }
    return { count, totalMinutes };
  }, [dayGroups]);

  if (!open) return null;

  const handleOpenAddForm = () => {
    setFormSubject(filterSubject === 'all' ? formSubject : filterSubject);
    setFormDateKey(getColomboDateKey());
    setFormError(null);
    setShowAddForm(true);
  };

  const handleSubmitManual = (e: FormEvent) => {
    e.preventDefault();
    const res = validateAndBuildManualSession({
      subject: formSubject,
      dateKey: formDateKey,
      hours: formHours,
      minutes: formMinutes,
      note: formNote,
    });
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    onAddManualSession(res.session);
    // Keep the newly added session visible if the user was filtering another subject
    if (filterSubject !== 'all' && filterSubject !== res.session.subject) {
      setFilterSubject(res.session.subject);
    }
    setFormError(null);
    setFormNote('');
    setFormHours('1');
    setFormMinutes('0');
    setFormDateKey(getColomboDateKey());
    setShowAddForm(false);
  };

  return (
    <div
      className="safe-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-sessions-log-title"
      data-testid="study-sessions-log-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="obsidian-glass flex max-h-[min(88dvh,100%)] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-white/14 !bg-[#101013] shadow-[0_32px_96px_-24px_rgba(0,0,0,0.95)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id="study-sessions-log-title"
              className="text-lg font-bold tracking-[-0.02em] text-white"
            >
              Study Sessions
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA] tabular-nums">
              {filteredSummary.count} {filteredSummary.count === 1 ? 'session' : 'sessions'}
              {filteredSummary.totalMinutes > 0 && (
                <>
                  <span className="mx-1.5 text-[#52525B]" aria-hidden="true">
                    ·
                  </span>
                  {formatMinutesHuman(filteredSummary.totalMinutes)} total
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="toggle-add-manual-time-btn"
              onClick={() => {
                if (showAddForm) {
                  setShowAddForm(false);
                  setFormError(null);
                } else {
                  handleOpenAddForm();
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Time</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Study Sessions Log"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:bg-white/[0.1] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="border-b border-white/[0.07] px-5 py-3 sm:px-6">
          <div
            role="radiogroup"
            aria-label="Filter sessions by subject"
            className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] p-1"
          >
            {(
              [
                { value: 'all', label: 'All' },
                { value: 'biology', label: 'Biology' },
                { value: 'chemistry', label: 'Chemistry' },
                { value: 'physics', label: 'Physics' },
              ] as const
            ).map((opt) => {
              const selected = filterSubject === opt.value;
              const subjDot =
                opt.value === 'all' ? null : getSubjectColorClasses(opt.value).dot;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setFilterSubject(opt.value);
                    setConfirmDeleteId(null);
                  }}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap select-none transition-colors duration-[180ms] ${
                    selected
                      ? 'border border-white/22 bg-white/[0.15] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                      : 'border border-transparent text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {subjDot && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${subjDot}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Manual Add Time Form */}
          {showAddForm && (
            <form
              onSubmit={handleSubmitManual}
              noValidate
              data-testid="manual-study-time-form"
              className="mb-5 rounded-[20px] border border-white/14 bg-white/[0.03] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-wide text-white uppercase">
                  Log Study Time Manually
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setFormError(null);
                  }}
                  className="text-xs text-[#71717A] transition-colors hover:text-white"
                >
                  Cancel
                </button>
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Subject Selector */}
                <div>
                  <label
                    htmlFor="manual-session-subject"
                    className="block text-[11px] font-medium text-[#A1A1AA]"
                  >
                    Subject
                  </label>
                  <select
                    id="manual-session-subject"
                    value={formSubject}
                    onChange={(e) => {
                      setFormSubject(e.target.value as SubjectId);
                      setFormError(null);
                    }}
                    className="mt-1.5 h-10 w-full rounded-xl border border-white/12 bg-[#0E0E11] px-3 text-sm text-white focus:border-white/30 focus:outline-none"
                  >
                    {SUBJECT_LIST.map((s) => (
                      <option key={s.id} value={s.id} className="bg-[#0E0E11] text-white">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Date Picker (no future dates) */}
                <div>
                  <label
                    htmlFor="manual-session-date"
                    className="block text-[11px] font-medium text-[#A1A1AA]"
                  >
                    Date
                  </label>
                  <input
                    id="manual-session-date"
                    type="date"
                    value={formDateKey}
                    max={todayColomboKey}
                    min="2020-01-01"
                    onChange={(e) => {
                      setFormDateKey(e.target.value);
                      setFormError(null);
                    }}
                    className="mt-1.5 h-10 w-full rounded-xl border border-white/12 bg-[#0E0E11] px-3 text-sm text-white tabular-nums [color-scheme:dark] focus:border-white/30 focus:outline-none"
                  />
                </div>

                {/* Duration Hours + Minutes */}
                <div className="grid grid-cols-2 gap-2.5 sm:col-span-2">
                  <div>
                    <label
                      htmlFor="manual-session-hours"
                      className="block text-[11px] font-medium text-[#A1A1AA]"
                    >
                      Hours
                    </label>
                    <input
                      id="manual-session-hours"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={24}
                      step={1}
                      value={formHours}
                      onChange={(e) => {
                        setFormHours(e.target.value);
                        setFormError(null);
                      }}
                      className="mt-1.5 h-10 w-full rounded-xl border border-white/12 bg-[#0E0E11] px-3 text-sm text-white tabular-nums focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="manual-session-minutes"
                      className="block text-[11px] font-medium text-[#A1A1AA]"
                    >
                      Minutes
                    </label>
                    <input
                      id="manual-session-minutes"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={1440}
                      step={1}
                      value={formMinutes}
                      onChange={(e) => {
                        setFormMinutes(e.target.value);
                        setFormError(null);
                      }}
                      className="mt-1.5 h-10 w-full rounded-xl border border-white/12 bg-[#0E0E11] px-3 text-sm text-white tabular-nums focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional Short Note */}
                <div className="sm:col-span-2">
                  <label
                    htmlFor="manual-session-note"
                    className="block text-[11px] font-medium text-[#A1A1AA]"
                  >
                    Note <span className="text-[#52525B]">(optional)</span>
                  </label>
                  <input
                    id="manual-session-note"
                    type="text"
                    maxLength={160}
                    value={formNote}
                    onChange={(e) => setFormNote(e.target.value)}
                    placeholder="e.g., Organic mechanisms revision or timed essay practice"
                    className="mt-1.5 h-10 w-full rounded-xl border border-white/12 bg-[#0E0E11] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/30 focus:outline-none"
                  />
                </div>
              </div>

              {formError && (
                <p
                  role="alert"
                  data-testid="manual-session-error"
                  className="mt-3 rounded-xl border border-white/20 bg-white/[0.06] px-3 py-2 text-xs text-white"
                >
                  {formError}
                </p>
              )}

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setFormError(null);
                  }}
                  className="inline-flex h-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="save-manual-session-btn"
                  className="inline-flex h-9 items-center justify-center rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors hover:bg-[#E4E4E7] active:scale-[0.98]"
                >
                  Save Time
                </button>
              </div>
            </form>
          )}

          {/* Sessions List or Quiet Empty State */}
          {loadingCloud && dayGroups.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#71717A]">
              Loading study sessions…
            </div>
          ) : dayGroups.length === 0 ? (
            <div
              data-testid="study-sessions-empty-state"
              className="flex flex-col items-center justify-center rounded-[20px] border border-white/[0.07] bg-white/[0.02] px-6 py-12 text-center"
            >
              <Clock className="h-5 w-5 text-[#52525B]" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-white">
                {filterSubject === 'all'
                  ? 'No study sessions logged yet'
                  : `No ${SUBJECT_MAP[filterSubject].name} sessions logged yet`}
              </p>
              <p className="mt-1 max-w-xs text-xs text-[#71717A]">
                Complete a Study Mode session, finish a Past Paper, or add study time manually above.
              </p>
            </div>
          ) : (
            <div className="space-y-5" data-testid="study-sessions-day-list">
              {dayGroups.map((group) => (
                <section key={group.dateKey} aria-label={group.label}>
                  <div className="mb-2 flex items-center justify-between px-1 text-xs tabular-nums">
                    <h3 className="font-semibold text-[#D4D4D8]">{group.label}</h3>
                    <span className="text-[#71717A]">{formatMinutesHuman(group.totalMinutes)}</span>
                  </div>

                  <div className="divide-y divide-white/[0.07] overflow-hidden rounded-[20px] border border-white/[0.09] bg-white/[0.02]">
                    {group.sessions.map((session) => {
                      const source = resolveStudySessionSource(session);
                      const sourceLabel = getStudySessionSourceLabel(source);
                      const subjectMeta = SUBJECT_MAP[session.subject];
                      const subjColors = getSubjectColorClasses(session.subject);
                      const durationLabel = formatMinutesHuman(
                        Math.max(1, Math.round(session.durationSeconds / 60)),
                      );
                      const compactDate = formatSessionCompactDate(
                        getSessionColomboDateKey(session),
                      );
                      const isConfirming = confirmDeleteId === session.id;
                      const noteText = session.intention.trim();

                      return (
                        <div
                          key={session.id}
                          data-testid={`session-log-row-${session.id}`}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.025]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] uppercase ${subjColors.pill}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`}
                                  aria-hidden="true"
                                />
                                <span>{subjColors.shortTag}</span>
                              </span>
                              <span className="text-sm font-semibold text-white">
                                {subjectMeta.name}
                              </span>
                              <span
                                className="text-xs text-[#52525B]"
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span className="text-sm font-semibold text-[#E4E4E7] tabular-nums">
                                {durationLabel}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-wide ${SOURCE_BADGE_STYLE[source]}`}
                              >
                                {sourceLabel}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#71717A] tabular-nums">
                              <span>{compactDate}</span>
                              {noteText && (
                                <>
                                  <span className="text-[#3F3F46]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="truncate text-[#A1A1AA]">{noteText}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  data-testid={`confirm-delete-session-${session.id}`}
                                  onClick={() => {
                                    onDeleteSession(session.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="inline-flex h-8 items-center justify-center rounded-full border border-rose-500/40 bg-rose-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="inline-flex h-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                data-testid={`delete-session-${session.id}`}
                                onClick={() => setConfirmDeleteId(session.id)}
                                aria-label={`Delete ${subjectMeta.name} ${durationLabel} session`}
                                title="Delete session"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.03] text-[#71717A] transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
