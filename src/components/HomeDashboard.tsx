import { ArrowUpRight, Settings } from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import { WorkedHoursChart } from './WorkedHoursChart';
import { TodoListCard } from './TodoListCard';
import { SUBJECT_LIST } from '../data/syllabus';
import type { StudySession, SubjectId, TodoItem } from '../types/lockin';
import {
  formatMinutesHuman,
  getColomboDisplayStamp,
  getDaysUntilExam,
} from '../lib/time';

interface HomeDashboardProps {
  examDate: string;
  sessions: readonly StudySession[];
  todos: readonly TodoItem[];
  onAddTodo: (text: string) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
  onOpenSubject: (subject: SubjectId, sourceEl: Element | null) => void;
  onOpenSettings: () => void;
}

export function HomeDashboard({
  examDate,
  sessions,
  todos,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  onOpenSubject,
  onOpenSettings,
}: HomeDashboardProps) {
  const daysLeft = getDaysUntilExam(examDate);
  const colomboStamp = getColomboDisplayStamp();

  const subjectMinutes = (subject: SubjectId) =>
    sessions
      .filter((s) => s.subject === subject)
      .reduce((acc, s) => acc + s.durationSeconds / 60, 0);

  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-14 pt-6 sm:px-8 sm:pt-8">
      {/* Quiet top bar: minimal wordmark/date stamp + single Settings gear */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <span className="text-sm font-bold tracking-[-0.02em] text-white whitespace-nowrap shrink-0">
            LockIn 27
          </span>
          <span className="hidden text-xs text-[#52525B] sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="hidden text-xs text-[#A1A1AA] tabular-nums sm:inline">
            {colomboStamp}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          className="obsidian-glass-interactive inline-flex h-11 w-11 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
        >
          <Settings className="h-[18px] w-[18px]" />
        </button>
      </header>

      {/* 1. Giant Bare 2027 A/L Exam Countdown — bare typography directly on the fluid canvas */}
      <section
        aria-label="2027 A/L Exam Countdown"
        className="flex flex-col items-center justify-center pb-10 pt-8 text-center sm:pb-12 sm:pt-10"
      >
        <p className="text-xs font-medium tracking-[0.18em] text-[#A1A1AA] uppercase">
          2027 G.C.E. A/L Countdown
        </p>
        <div className="mt-3 flex items-baseline justify-center gap-3 sm:gap-4">
          <RollingNumber
            value={daysLeft}
            ariaLabel={`${daysLeft} days until 2027 A/L exam`}
            className="text-[clamp(4.5rem,13vw,8.5rem)] font-extrabold leading-none tracking-[-0.05em] text-white"
          />
          <span className="text-lg font-medium tracking-tight text-[#A1A1AA] sm:text-2xl">
            days
          </span>
        </div>
        <p className="mt-3 text-xs text-[#52525B] tabular-nums">
          Target {examDate} · Asia/Colombo (+05:30)
        </p>
      </section>

      {/* 2 & 3. Worked Hours Graph + Simple To-Do List */}
      <section
        aria-label="Worked Hours and To-Do"
        className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12"
      >
        <div className="lg:col-span-7">
          <WorkedHoursChart sessions={sessions} />
        </div>
        <div className="lg:col-span-5">
          <TodoListCard
            todos={todos}
            onAdd={onAddTodo}
            onToggle={onToggleTodo}
            onDelete={onDeleteTodo}
          />
        </div>
      </section>

      {/* 4. Three Big-Ass Subject Buttons — Biology · Chemistry · Physics */}
      <section aria-label="Subjects" className="mt-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {SUBJECT_LIST.map((subject) => {
            const mins = subjectMinutes(subject.id);
            return (
              <button
                key={subject.id}
                type="button"
                onClick={(e) => onOpenSubject(subject.id, e.currentTarget)}
                className="obsidian-glass-interactive group relative flex min-h-[144px] w-full flex-col justify-between rounded-[24px] p-6 text-left sm:min-h-[164px] sm:p-7"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-xs font-medium tracking-[0.14em] text-[#52525B] transition-colors group-hover:text-[#A1A1AA]">
                    {subject.shortCode}
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-[#52525B] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
                </div>

                <div>
                  <h2 className="text-2xl font-bold tracking-[-0.03em] text-white sm:text-[1.75rem]">
                    {subject.name}
                  </h2>
                  <p className="mt-1.5 text-xs text-[#A1A1AA] tabular-nums">
                    {subject.unitCount} units
                    <span className="mx-1.5 text-[#52525B]" aria-hidden="true">
                      ·
                    </span>
                    {formatMinutesHuman(mins)} logged
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
