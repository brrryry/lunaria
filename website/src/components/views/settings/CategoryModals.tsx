'use client';

import React from 'react';
import { Trash2, Loader2, Tag, X } from 'lucide-react';
import type { Category } from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { CATEGORY_GROUPS, PRESET_COLORS } from './types';

interface DeleteCategoryModalProps {
  deletingCategory: Category;
  categoriesList: Category[];
  reassignTarget: string;
  isSubmitting: boolean;
  onReassignTargetChange: (target: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeleteCategoryModal: React.FC<DeleteCategoryModalProps> = ({
  deletingCategory,
  categoriesList,
  reassignTarget,
  isSubmitting,
  onReassignTargetChange,
  onConfirm,
  onClose,
}) => (
  <Overlay
    open={true}
    onClose={onClose}
    variant="modal"
    maxWidthClass="max-w-md"
    titleId="delete-category-modal-title"
    panelClassName="bg-white dark:bg-[#10141f] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4 text-slate-900 dark:text-slate-100"
  >
    <div className="flex items-start justify-between">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 flex items-center justify-center">
          <Trash2 className="w-5 h-5" />
        </div>
        <div>
          <h3
            id="delete-category-modal-title"
            className="text-sm font-bold text-slate-900 dark:text-white"
          >
            {deletingCategory.isSystem ? 'Remove Default Category' : 'Delete Custom Category'}
          </h3>
          <p className="text-xs mt-0.5 font-semibold text-rose-600 dark:text-rose-300">
            &quot;{deletingCategory.name}&quot;
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>

    <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
      {deletingCategory.isSystem ? (
        <p>
          This will hide{' '}
          <strong className="text-slate-900 dark:text-white">{deletingCategory.name}</strong> from
          your account. You can restore it anytime in Settings.
        </p>
      ) : (
        <p>
          This will permanently delete custom category{' '}
          <strong className="text-slate-900 dark:text-white">{deletingCategory.name}</strong>.
        </p>
      )}
    </div>

    {/* Reassignment Dropdown */}
    <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800/80">
      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
        Reassign Existing Transactions:
      </label>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        Existing transactions in &quot;{deletingCategory.name}&quot; will be automatically migrated to:
      </p>
      <select
        value={reassignTarget}
        onChange={(e) => onReassignTargetChange(e.target.value)}
        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
      >
        <option value="Uncategorized">Mark as &quot;Uncategorized&quot; (Flag for Review)</option>
        {categoriesList
          .filter((c) => c.id !== deletingCategory.id)
          .map((c) => (
            <option key={c.id} value={c.name}>
              {c.name} ({c.group})
            </option>
          ))}
      </select>
    </div>

    <div className="flex items-center justify-end gap-2.5 pt-2">
      <button
        type="button"
        onClick={onClose}
        className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="button"
        disabled={isSubmitting}
        onClick={onConfirm}
        className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 shadow-sm transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Removing...</span>
          </>
        ) : (
          <span>Remove &amp; Reassign</span>
        )}
      </button>
    </div>
  </Overlay>
);

interface CategoryFormModalProps {
  editingCategory: Category | null;
  nameInput: string;
  groupInput: string;
  colorInput: string;
  isSubmitting: boolean;
  onNameChange: (val: string) => void;
  onGroupChange: (val: string) => void;
  onColorChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const CategoryFormModal: React.FC<CategoryFormModalProps> = ({
  editingCategory,
  nameInput,
  groupInput,
  colorInput,
  isSubmitting,
  onNameChange,
  onGroupChange,
  onColorChange,
  onSubmit,
  onClose,
}) => (
  <Overlay
    open={true}
    onClose={onClose}
    variant="modal"
    maxWidthClass="max-w-md"
    titleId="category-form-modal-title"
    panelClassName="bg-white dark:bg-[#10141f] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-6 space-y-4 text-slate-900 dark:text-slate-100"
  >
    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
      <div className="flex items-center gap-2.5">
        <Tag className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
        <h3
          id="category-form-modal-title"
          className="text-sm font-bold text-slate-900 dark:text-white"
        >
          {editingCategory ? 'Edit Category' : 'Create Custom Category'}
        </h3>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>

    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Category Name</label>
        <input
          type="text"
          required
          value={nameInput}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="e.g. Pet Care, Software Subscriptions"
          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Category Group</label>
        <select
          value={groupInput}
          onChange={(e) => onGroupChange(e.target.value)}
          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
        >
          {CATEGORY_GROUPS.map((group) => (
            <option key={group} value={group} className="bg-white dark:bg-slate-950">
              {group}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Badge Color</label>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {PRESET_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Select color ${color}`}
              onClick={() => onColorChange(color)}
              className={`w-8 h-8 rounded-full transition-transform cursor-pointer ${
                colorInput === color
                  ? 'scale-110 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#10141f] ring-indigo-500 dark:ring-white'
                  : 'opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800/80">
        <button
          type="button"
          onClick={onClose}
          className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting || !nameInput.trim()}
          className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <span>{editingCategory ? 'Update Category' : 'Create Category'}</span>
          )}
        </button>
      </div>
    </form>
  </Overlay>
);
