import { useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Check, ExternalLink, Link2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { SPRING_UI } from '../lib/motion';
import { ERROR_TAGS } from '../lib/paperPacks';
import { SUBJECT_MAP, getUnitById, getUnitCodeLabel, getUnitTitle, getUnitsBySubject } from '../data/syllabus';
import { getColomboDateKey } from '../lib/time';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  ErrorTag,
  MistakeEntry,
  PaperLogType,
  PastPaperLog,
  ResourceLink,
  SubjectId,
  TopicMedium,
} from '../types/lockin';

interface SubjectLogsTabProps {
  subject: SubjectId;
  topicMedium: TopicMedium;
  pastPaperLogs: readonly PastPaperLog[];
  mistakes: readonly MistakeEntry[];
  resources: readonly ResourceLink[];
  onAddPastPaperLog: (entry: Omit<PastPaperLog, 'id' | 'createdAt'>) => void;
  onUpdatePastPaperLog: (
    id: string,
    patch: Partial<Omit<PastPaperLog, 'id' | 'subject' | 'createdAt'>>,
  ) => void;
  onDeletePastPaperLog: (id: string) => void;
  onAddMistake: (entry: Omit<MistakeEntry, 'id' | 'createdAt'>) => void;
  onToggleMistakeReviewed: (id: string) => void;
  onDeleteMistake: (id: string) => void;
  onAddResource: (entry: Omit<ResourceLink, 'id' | 'createdAt'>) => void;
  onDeleteResource: (id: string) => void;
}

export function SubjectLogsTab({
  subject,
  topicMedium,
  pastPaperLogs,
  mistakes,
  resources,
  onAddPastPaperLog,
  onUpdatePastPaperLog,
  onDeletePastPaperLog,
  onAddMistake,
  onToggleMistakeReviewed,
  onDeleteMistake,
  onAddResource,
  onDeleteResource,
}: SubjectLogsTabProps) {
  const meta = SUBJECT_MAP[subject];
  const subjColors = getSubjectColorClasses(subject);
  const units = useMemo(() => getUnitsBySubject(subject), [subject]);

  // Score Log Add Form
  const [paperYear, setPaperYear] = useState('2024');
  const [paperLabel, setPaperLabel] = useState('');
  const [paperType, setPaperType] = useState<PaperLogType>('Paper I (MCQ)');
  const [paperDate, setPaperDate] = useState(() => getColomboDateKey());
  const [paperScore, setPaperScore] = useState('');
  const [paperMax, setPaperMax] = useState('50');
  const [paperNotes, setPaperNotes] = useState('');

  // Inline Edit Score Log State
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editYear, setEditYear] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [editType, setEditType] = useState<PaperLogType>('Paper I (MCQ)');
  const [editDate, setEditDate] = useState('');
  const [editScore, setEditScore] = useState('');
  const [editMax, setEditMax] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Mistake Bank Form & Filters
  const [mistakeTitle, setMistakeTitle] = useState('');
  const [mistakeDetails, setMistakeDetails] = useState('');
  const [mistakeUnitId, setMistakeUnitId] = useState<string>('');
  const [mistakeTag, setMistakeTag] = useState<ErrorTag | ''>('');
  const [filterUnitId, setFilterUnitId] = useState<string>('all');
  const [filterTag, setFilterTag] = useState<string>('all');

  // Resource Links Vault Form
  const [resTitle, setResTitle] = useState('');
  const [resUnitId, setResUnitId] = useState<string>('');
  const [resUrl, setResUrl] = useState('');

  const filteredMistakes = useMemo(() => {
    return mistakes.filter((m) => {
      if (filterUnitId !== 'all' && (m.unitId ?? '') !== filterUnitId) return false;
      if (filterTag !== 'all' && (m.errorTag ?? '') !== filterTag) return false;
      return true;
    });
  }, [mistakes, filterUnitId, filterTag]);

  const handlePaperSubmit = (e: FormEvent) => {
    e.preventDefault();
    const yr = Number(paperYear);
    const sc = Number(paperScore);
    const mx = Number(paperMax);
    if (Number.isNaN(yr) || Number.isNaN(sc) || Number.isNaN(mx) || mx <= 0 || sc < 0 || sc > mx) {
      return;
    }
    onAddPastPaperLog({
      subject,
      year: yr,
      paperLabel: paperLabel.trim() || undefined,
      paperType,
      score: sc,
      maxScore: mx,
      notes: paperNotes.trim(),
      dateKey: paperDate || getColomboDateKey(),
    });
    setPaperScore('');
    setPaperLabel('');
    setPaperNotes('');
  };

  const startEditLog = (log: PastPaperLog) => {
    setEditingLogId(log.id);
    setEditYear(String(log.year));
    setEditLabel(log.paperLabel ?? '');
    setEditType(log.paperType);
    setEditDate(log.dateKey);
    setEditScore(String(log.score));
    setEditMax(String(log.maxScore));
    setEditNotes(log.notes);
  };

  const handleSaveEditLog = (e: FormEvent) => {
    e.preventDefault();
    if (!editingLogId) return;
    const yr = Number(editYear);
    const sc = Number(editScore);
    const mx = Number(editMax);
    if (Number.isNaN(yr) || Number.isNaN(sc) || Number.isNaN(mx) || mx <= 0 || sc < 0 || sc > mx) {
      return;
    }
    onUpdatePastPaperLog(editingLogId, {
      year: yr,
      paperLabel: editLabel.trim() || undefined,
      paperType: editType,
      dateKey: editDate || getColomboDateKey(),
      score: sc,
      maxScore: mx,
      notes: editNotes.trim(),
    });
    setEditingLogId(null);
  };

  const handleMistakeSubmit = (e: FormEvent) => {
    e.preventDefault();
    const title = mistakeTitle.trim();
    if (!title) return;
    onAddMistake({
      subject,
      unitId: mistakeUnitId || null,
      title,
      details: mistakeDetails.trim(),
      resourceUrl: '',
      errorTag: mistakeTag || null,
      reviewed: false,
    });
    setMistakeTitle('');
    setMistakeDetails('');
    setMistakeTag('');
  };

  const handleResourceSubmit = (e: FormEvent) => {
    e.preventDefault();
    const title = resTitle.trim();
    const url = resUrl.trim();
    if (!title || !/^https?:\/\//i.test(url)) return;
    onAddResource({
      subject,
      unitId: resUnitId || null,
      title,
      url,
    });
    setResTitle('');
    setResUrl('');
    setResUnitId('');
  };

  return (
    <div className="mt-6 space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Score Log (Paper I MCQ & Paper II Essay / Structured) with inline edit/delete */}
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <h2 className="text-base font-semibold text-white">Score Log</h2>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Track Paper I (MCQ) and Paper II (Essay / Structured) results for {meta.name}.
          </p>

          <form onSubmit={handlePaperSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="paper-year" className="block text-[11px] text-[#A1A1AA]">
                  Year
                </label>
                <input
                  id="paper-year"
                  type="number"
                  min={1995}
                  max={2027}
                  value={paperYear}
                  onChange={(e) => setPaperYear(e.target.value)}
                  required
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white tabular-nums focus:border-white/25 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="paper-type" className="block text-[11px] text-[#A1A1AA]">
                  Paper Type
                </label>
                <select
                  id="paper-type"
                  value={paperType}
                  onChange={(e) => {
                    const val = e.target.value as PaperLogType;
                    setPaperType(val);
                    setPaperMax(val === 'Paper I (MCQ)' ? '50' : '100');
                  }}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#121215] px-3 text-xs text-white focus:border-white/25 focus:outline-none"
                >
                  <option value="Paper I (MCQ)">Paper I (MCQ)</option>
                  <option value="Paper II (Essay / Structured)">
                    Paper II (Essay / Structured)
                  </option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="paper-label" className="block text-[11px] text-[#A1A1AA]">
                  Paper Label (optional)
                </label>
                <input
                  id="paper-label"
                  type="text"
                  value={paperLabel}
                  onChange={(e) => setPaperLabel(e.target.value)}
                  placeholder="e.g. 2024 A/L Term 2"
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="paper-date" className="block text-[11px] text-[#A1A1AA]">
                  Date
                </label>
                <input
                  id="paper-date"
                  type="date"
                  value={paperDate}
                  onChange={(e) => setPaperDate(e.target.value)}
                  required
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs text-white tabular-nums focus:border-white/25 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="paper-score" className="block text-[11px] text-[#A1A1AA]">
                  Marks
                </label>
                <input
                  id="paper-score"
                  type="number"
                  step="0.5"
                  min={0}
                  max={Number(paperMax) || 100}
                  value={paperScore}
                  onChange={(e) => setPaperScore(e.target.value)}
                  placeholder="e.g. 42"
                  required
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white tabular-nums placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="paper-max" className="block text-[11px] text-[#A1A1AA]">
                  Out of
                </label>
                <input
                  id="paper-max"
                  type="number"
                  min={1}
                  value={paperMax}
                  onChange={(e) => setPaperMax(e.target.value)}
                  required
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white tabular-nums focus:border-white/25 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="paper-notes" className="block text-[11px] text-[#A1A1AA]">
                Short Note (optional)
              </label>
              <input
                id="paper-notes"
                type="text"
                value={paperNotes}
                onChange={(e) => setPaperNotes(e.target.value)}
                placeholder="Timing, structured part B, etc."
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
            >
              <Plus className="h-4 w-4" />
              <span>Log Paper Score</span>
            </button>
          </form>

          <div className="mt-5 divide-y divide-white/[0.06]">
            {pastPaperLogs.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#52525B]">
                No paper scores logged yet — record your first Paper I or Paper II mark above.
              </p>
            ) : (
              pastPaperLogs.map((log) => {
                const pct = Math.round((log.score / log.maxScore) * 100);
                const isEditing = editingLogId === log.id;

                if (isEditing) {
                  return (
                    <form key={log.id} onSubmit={handleSaveEditLog} className="space-y-2.5 py-3">
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          value={editYear}
                          onChange={(e) => setEditYear(e.target.value)}
                          aria-label="Edit year"
                          className="h-9 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white tabular-nums"
                        />
                        <input
                          type="number"
                          step="0.5"
                          value={editScore}
                          onChange={(e) => setEditScore(e.target.value)}
                          aria-label="Edit score"
                          className="h-9 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white tabular-nums"
                        />
                        <input
                          type="number"
                          value={editMax}
                          onChange={(e) => setEditMax(e.target.value)}
                          aria-label="Edit max score"
                          className="h-9 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white tabular-nums"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          placeholder="Paper label"
                          aria-label="Edit paper label"
                          className="h-9 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white"
                        />
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          aria-label="Edit date"
                          className="h-9 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white tabular-nums"
                        />
                      </div>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Short note"
                        aria-label="Edit score note"
                        className="h-9 w-full rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-xs text-white"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingLogId(null)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/12 px-3 text-xs text-[#A1A1AA] hover:text-white"
                        >
                          <X className="h-3 w-3" />
                          <span>Cancel</span>
                        </button>
                        <button
                          type="submit"
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-[#0A0A0C]"
                        >
                          <Check className="h-3 w-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    </form>
                  );
                }

                return (
                  <div key={log.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-sm text-white tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-[0.08em] uppercase ${subjColors.pill}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`}
                            aria-hidden="true"
                          />
                          <span>{subjColors.shortTag}</span>
                        </span>
                        <span className="font-semibold">
                          {log.paperLabel ? log.paperLabel : log.year}
                        </span>
                        <span className="text-[#52525B]">·</span>
                        <span className="text-xs text-[#A1A1AA]">{log.paperType}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#52525B] tabular-nums">
                        {log.dateKey}
                        {log.notes ? ` · ${log.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="mr-1.5 text-right tabular-nums">
                        <span className="block text-sm font-bold text-white">
                          {log.score}/{log.maxScore}
                        </span>
                        <span className="block text-[11px] text-[#A1A1AA]">{pct}%</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => startEditLog(log)}
                        aria-label={`Edit ${log.year} ${log.paperType} score`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] transition-colors duration-[180ms] hover:bg-white/[0.08] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePastPaperLog(log.id)}
                        aria-label={`Delete ${log.year} ${log.paperType} score`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] transition-colors duration-[180ms] hover:bg-rose-500/10 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 2. Mistakes Bank (Manual + Auto-Captured MCQ Errors, Filterable + Reviewed Toggle) */}
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Mistakes Bank</h2>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Log tricky traps and review takeaways with unit &amp; error-tag filters.
              </p>
            </div>
            <span className="text-[11px] text-[#A1A1AA] tabular-nums">
              {mistakes.filter((m) => m.reviewed).length}/{mistakes.length} reviewed
            </span>
          </div>

          <form onSubmit={handleMistakeSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="mistake-title" className="block text-[11px] text-[#A1A1AA]">
                Mistake or Trap
              </label>
              <input
                id="mistake-title"
                type="text"
                value={mistakeTitle}
                onChange={(e) => setMistakeTitle(e.target.value)}
                placeholder="e.g. Sign convention on work done by gas"
                required
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="mistake-unit" className="block text-[11px] text-[#A1A1AA]">
                  Unit (optional)
                </label>
                <select
                  id="mistake-unit"
                  value={mistakeUnitId}
                  onChange={(e) => setMistakeUnitId(e.target.value)}
                  className={`mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#121215] px-3 text-xs text-white focus:border-white/25 focus:outline-none ${
                    topicMedium === 'si' ? 'font-sinhala' : ''
                  }`}
                >
                  <option value="">All units</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {getUnitCodeLabel(u)}. {getUnitTitle(u, topicMedium)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mistake-tag" className="block text-[11px] text-[#A1A1AA]">
                  Error Tag
                </label>
                <select
                  id="mistake-tag"
                  value={mistakeTag}
                  onChange={(e) => setMistakeTag(e.target.value as ErrorTag | '')}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#121215] px-3 text-xs text-white focus:border-white/25 focus:outline-none"
                >
                  <option value="">None</option>
                  {ERROR_TAGS.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="mistake-details" className="block text-[11px] text-[#A1A1AA]">
                Fix / Key Takeaway
              </label>
              <textarea
                id="mistake-details"
                rows={2}
                value={mistakeDetails}
                onChange={(e) => setMistakeDetails(e.target.value)}
                placeholder="What to check next time..."
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 text-sm font-medium text-white transition-colors duration-[180ms] hover:bg-white/18"
            >
              <Plus className="h-4 w-4" />
              <span>Add to Mistakes Bank</span>
            </button>
          </form>

          {/* Filter bar (Unit + Error Tag) */}
          {mistakes.length > 0 && (
            <div className="mt-5 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-4">
              <select
                aria-label="Filter mistakes by unit"
                value={filterUnitId}
                onChange={(e) => setFilterUnitId(e.target.value)}
                className={`h-9 rounded-xl border border-white/10 bg-[#121215] px-2.5 text-xs text-white ${
                  topicMedium === 'si' ? 'font-sinhala' : ''
                }`}
              >
                <option value="all">All Units</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {getUnitCodeLabel(u)}. {getUnitTitle(u, topicMedium)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter mistakes by error tag"
                value={filterTag}
                onChange={(e) => setFilterTag(e.target.value)}
                className="h-9 rounded-xl border border-white/10 bg-[#121215] px-2.5 text-xs text-white"
              >
                <option value="all">All Error Tags</option>
                {ERROR_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="mt-4 divide-y divide-white/[0.06]">
            {filteredMistakes.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#52525B]">
                {mistakes.length === 0
                  ? 'No mistakes logged yet — add your first trap or key takeaway above.'
                  : 'No mistakes match the selected unit or error tag.'}
              </p>
            ) : (
              filteredMistakes.map((m) => {
                const u = getUnitById(m.unitId);
                const reviewed = Boolean(m.reviewed);
                return (
                  <div key={m.id} className="flex items-start justify-between gap-3 py-3">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      transition={SPRING_UI}
                      onClick={() => onToggleMistakeReviewed(m.id)}
                      aria-pressed={reviewed}
                      aria-label={
                        reviewed
                          ? `Mark "${m.title}" unreviewed`
                          : `Mark "${m.title}" reviewed`
                      }
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-[180ms] ${
                        reviewed
                          ? subjColors.check
                          : 'border-white/25 bg-white/[0.03] text-transparent hover:border-white/50'
                      }`}
                    >
                      <Check className="h-3 w-3" strokeWidth={2.8} />
                    </motion.button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold tracking-[0.08em] uppercase ${subjColors.pill}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`}
                            aria-hidden="true"
                          />
                          <span>{subjColors.shortTag}</span>
                        </span>
                        <p
                          className={`text-sm font-medium ${
                            reviewed ? 'text-[#52525B] line-through' : 'text-white'
                          }`}
                        >
                          {m.title}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                        {m.errorTag ?? 'Note'}
                        {u ? ` · ${getUnitTitle(u, topicMedium)}` : ''}
                      </p>
                      {m.details && (
                        <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                          {m.details}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteMistake(m.id)}
                      aria-label={`Delete mistake "${m.title}"`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#52525B] transition-colors duration-[180ms] hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* 3. Resource Links Vault */}
      <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Resource Links Vault</h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Save personal or shared {meta.name} notes, past paper drives, and reference links.
            </p>
          </div>
          <span className="text-xs text-[#A1A1AA] tabular-nums">
            {resources.length} link{resources.length === 1 ? '' : 's'}
          </span>
        </div>

        <form
          onSubmit={handleResourceSubmit}
          className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12"
        >
          <input
            type="text"
            value={resTitle}
            onChange={(e) => setResTitle(e.target.value)}
            placeholder="Resource title..."
            aria-label="Resource title"
            required
            className="h-10 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none sm:col-span-4"
          />
          <select
            value={resUnitId}
            onChange={(e) => setResUnitId(e.target.value)}
            aria-label="Resource unit tag"
            className={`h-10 rounded-xl border border-white/10 bg-[#121215] px-3 text-xs text-white focus:border-white/25 focus:outline-none sm:col-span-3 ${
              topicMedium === 'si' ? 'font-sinhala' : ''
            }`}
          >
            <option value="">General {meta.name}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {getUnitCodeLabel(u)}. {getUnitTitle(u, topicMedium)}
              </option>
            ))}
          </select>
          <input
            type="url"
            value={resUrl}
            onChange={(e) => setResUrl(e.target.value)}
            placeholder="https://..."
            aria-label="Resource URL"
            required
            className="h-10 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none sm:col-span-3"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save Link</span>
          </button>
        </form>

        <div className="mt-4 divide-y divide-white/[0.06]">
          {resources.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#52525B]">
              No resource links saved yet — add a study folder, video, or past paper link above.
            </p>
          ) : (
            resources.map((res) => {
              const u = getUnitById(res.unitId);
              return (
                <div key={res.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Link2 className="h-4 w-4 shrink-0 text-[#52525B]" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{res.title}</p>
                      <p className="truncate text-[11px] text-[#A1A1AA]">
                        {u ? getUnitTitle(u, topicMedium) : `General ${meta.name}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs font-medium text-white transition-colors duration-[180ms] hover:bg-white/12"
                    >
                      <span>Open</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onDeleteResource(res.id)}
                      aria-label={`Delete resource "${res.title}"`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] transition-colors duration-[180ms] hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
