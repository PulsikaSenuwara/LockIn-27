import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Check, Plus, Trash2 } from 'lucide-react';
import { SPRING_UI } from '../lib/motion';
import type { TodoItem } from '../types/lockin';

interface TodoListCardProps {
  todos: readonly TodoItem[];
  onAdd: (text: string) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

export function TodoListCard({ todos, onAdd, onToggle, onDelete }: TodoListCardProps) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onAdd(cleaned);
    setDraft('');
  };

  const remaining = todos.filter((t) => !t.completed).length;

  return (
    <div className="obsidian-glass flex h-full flex-col rounded-[24px] p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-sm font-semibold tracking-tight text-white">To-Do</h2>
        <span className="text-xs text-[#A1A1AA] tabular-nums">
          {todos.length === 0 ? 'Clear' : `${remaining} remaining`}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-3.5 flex items-center gap-2">
        <label htmlFor="lockin-todo-input" className="sr-only">
          Add a task
        </label>
        <input
          id="lockin-todo-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a task and press Enter..."
          className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/25 focus:bg-white/[0.05] focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Add task"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-medium text-white transition-[background-color,transform] duration-[180ms] hover:bg-white/18 active:scale-[0.98] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Add</span>
        </button>
      </form>

      {todos.length === 0 ? (
        <p className="mt-4 py-3 text-center text-xs text-[#52525B]">
          No tasks queued. Keep today focused.
        </p>
      ) : (
        <ul className="mt-3.5 divide-y divide-white/[0.06]" aria-label="Task list">
          {todos.map((item) => (
            <li
              key={item.id}
              className="group flex min-h-[44px] items-center justify-between gap-3 py-2"
            >
              <button
                type="button"
                onClick={() => onToggle(item.id)}
                aria-pressed={item.completed}
                aria-label={item.completed ? `Mark "${item.text}" incomplete` : `Complete "${item.text}"`}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <motion.span
                  animate={{ scale: item.completed ? 1 : 0.96 }}
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_UI}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-[180ms] ${
                    item.completed
                      ? 'border-white bg-white text-[#0A0A0C]'
                      : 'border-white/25 bg-white/[0.03] text-transparent group-hover:border-white/45'
                  }`}
                >
                  <motion.span
                    initial={false}
                    animate={{
                      scale: item.completed ? 1 : 0.4,
                      opacity: item.completed ? 1 : 0,
                    }}
                    transition={SPRING_UI}
                    className="flex items-center justify-center"
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                  </motion.span>
                </motion.span>
                <span
                  className={`truncate text-sm transition-colors duration-[180ms] ${
                    item.completed ? 'text-[#52525B] line-through' : 'text-white'
                  }`}
                >
                  {item.text}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onDelete(item.id)}
                aria-label={`Delete "${item.text}"`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#52525B] opacity-75 transition-[opacity,background-color,color] duration-[180ms] hover:bg-rose-500/10 hover:text-rose-300 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
