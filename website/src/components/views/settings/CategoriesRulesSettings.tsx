'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Tag,
  Plus,
  Edit2,
  RotateCcw,
  Sliders,
  Search,
} from 'lucide-react';
import type {
  Category,
  CategoryRule,
  TransactionRule,
  TransactionRuleMatchField,
} from '@lunaria/types';
import { getTransactionDisplayCategory } from '@/lib/transactions';
import { API_BASE, PRESET_COLORS, getAuthHeaders } from './types';
import { CategoryFormModal, DeleteCategoryModal } from './CategoryModals';

interface CategoriesRulesSettingsProps {
  onRefreshData?: () => void;
  transactions?: any[];
  onExcludedCountChange?: (count: number) => void;
}

export const CategoriesRulesSettings: React.FC<CategoriesRulesSettingsProps> = ({
  onRefreshData,
  transactions = [],
  onExcludedCountChange,
}) => {
  const [categoriesList, setCategoriesList] = useState<Category[]>([]);
  const [excludedList, setExcludedList] = useState<Category[]>([]);
  const [rulesList, setRulesList] = useState<CategoryRule[]>([]);
  const [autoRulesList, setAutoRulesList] = useState<TransactionRule[]>([]);
  const [ruleMatchField, setRuleMatchField] = useState<TransactionRuleMatchField>('any');
  const [ruleMatchValue, setRuleMatchValue] = useState<string>('');
  const [ruleAssignCategory, setRuleAssignCategory] = useState<string>('');
  const [ruleExcludeFromBudget, setRuleExcludeFromBudget] = useState<boolean>(false);
  const [isApplyingRules, setIsApplyingRules] = useState<boolean>(false);
  const [isLoadingCategories, setIsLoadingCategories] = useState<boolean>(false);
  const [categorySubTab, setCategorySubTab] = useState<'categories' | 'rules'>('categories');
  const [categorySearch, setCategorySearch] = useState<string>('');

  // Modals & form state
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [isCreatingCategory, setIsCreatingCategory] = useState<boolean>(false);
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);
  const [reassignTarget, setReassignTarget] = useState<string>('Uncategorized');
  const [catNameInput, setCatNameInput] = useState<string>('');
  const [catGroupInput, setCatGroupInput] = useState<string>('Custom Categories');
  const [catColorInput, setCatColorInput] = useState<string>('#6366f1');
  const [isSubmittingCat, setIsSubmittingCat] = useState<boolean>(false);
  const [catActionSuccess, setCatActionSuccess] = useState<string | null>(null);

  const fetchCategoriesData = useCallback(async () => {
    try {
      setIsLoadingCategories(true);
      const [catsRes, excludedRes, rulesRes, autoRulesRes] = await Promise.all([
        fetch(`${API_BASE}/categories`, { headers: getAuthHeaders(), credentials: 'include' }),
        fetch(`${API_BASE}/categories/excluded`, { headers: getAuthHeaders(), credentials: 'include' }),
        fetch(`${API_BASE}/categories/rules/all`, { headers: getAuthHeaders(), credentials: 'include' }),
        fetch(`${API_BASE}/categories/rules`, { headers: getAuthHeaders(), credentials: 'include' }),
      ]);

      if (catsRes.ok) {
        const data = await catsRes.json();
        setCategoriesList(data);
      }
      if (excludedRes.ok) {
        const data = await excludedRes.json();
        setExcludedList(data);
        onExcludedCountChange?.(Array.isArray(data) ? data.length : 0);
      }
      if (rulesRes.ok) {
        const data = await rulesRes.json();
        setRulesList(data);
      }
      if (autoRulesRes.ok) {
        const data = await autoRulesRes.json();
        setAutoRulesList(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.warn('Failed to load categories/rules data:', err);
    } finally {
      setIsLoadingCategories(false);
    }
  }, [onExcludedCountChange]);

  useEffect(() => {
    fetchCategoriesData();
  }, [fetchCategoriesData]);

  const handleDeleteCategoryConfirm = async () => {
    if (!deletingCategory) return;
    try {
      setIsSubmittingCat(true);
      const res = await fetch(
        `${API_BASE}/categories/${deletingCategory.id}?reassignTo=${encodeURIComponent(reassignTarget)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
          credentials: 'include',
        },
      );
      if (res.ok) {
        setCatActionSuccess(
          `Removed "${deletingCategory.name}" and reassigned transactions to "${reassignTarget}".`
        );
        setTimeout(() => setCatActionSuccess(null), 4000);
        setDeletingCategory(null);
        await fetchCategoriesData();
        onRefreshData?.();
      }
    } finally {
      setIsSubmittingCat(false);
    }
  };

  const handleRestoreSingleCategory = async (catId: string, catName: string) => {
    try {
      setIsSubmittingCat(true);
      const res = await fetch(`${API_BASE}/categories/${catId}/restore`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        setCatActionSuccess(`Restored default category "${catName}".`);
        setTimeout(() => setCatActionSuccess(null), 4000);
        await fetchCategoriesData();
        onRefreshData?.();
      }
    } finally {
      setIsSubmittingCat(false);
    }
  };

  const handleRestoreAllDefaults = async () => {
    try {
      setIsSubmittingCat(true);
      const res = await fetch(`${API_BASE}/categories/restore-defaults`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        setCatActionSuccess('Restored all default categories.');
        setTimeout(() => setCatActionSuccess(null), 4000);
        await fetchCategoriesData();
        onRefreshData?.();
      }
    } finally {
      setIsSubmittingCat(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catNameInput.trim()) return;
    try {
      setIsSubmittingCat(true);
      if (editingCategory) {
        const res = await fetch(`${API_BASE}/categories/${editingCategory.id}`, {
          method: 'PATCH',
          headers: getAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            name: catNameInput.trim(),
            group: catGroupInput.trim(),
            color: catColorInput,
          }),
        });
        if (res.ok) {
          setCatActionSuccess(`Updated category "${catNameInput}".`);
          setTimeout(() => setCatActionSuccess(null), 4000);
          setEditingCategory(null);
          await fetchCategoriesData();
          onRefreshData?.();
        }
      } else {
        const res = await fetch(`${API_BASE}/categories`, {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            name: catNameInput.trim(),
            group: catGroupInput.trim(),
            color: catColorInput,
          }),
        });
        if (res.ok) {
          setCatActionSuccess(`Created category "${catNameInput}".`);
          setTimeout(() => setCatActionSuccess(null), 4000);
          setIsCreatingCategory(false);
          await fetchCategoriesData();
          onRefreshData?.();
        }
      }
    } finally {
      setIsSubmittingCat(false);
    }
  };

  const handleDeleteRule = async (ruleId: string, pattern: string) => {
    try {
      const res = await fetch(`${API_BASE}/categories/rules/${ruleId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        setCatActionSuccess(`Deleted auto-categorization rule for "${pattern}".`);
        setTimeout(() => setCatActionSuccess(null), 4000);
        await fetchCategoriesData();
      }
    } catch (err) {
      console.warn('Failed to delete rule:', err);
    }
  };

  return (
    <div className="space-y-6">
      {catActionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300 flex items-center gap-2 animate-in fade-in duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{catActionSuccess}</span>
        </div>
      )}

      {/* Header Actions & Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setCategorySubTab('categories')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              categorySubTab === 'categories'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Active Categories ({categoriesList.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setCategorySubTab('rules')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              categorySubTab === 'rules'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Rules ({rulesList.length + autoRulesList.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {excludedList.length > 0 && (
            <button
              type="button"
              onClick={handleRestoreAllDefaults}
              disabled={isSubmittingCat}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-all flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore All Defaults ({excludedList.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setCatNameInput('');
              setCatGroupInput('Custom Categories');
              setCatColorInput(PRESET_COLORS[0]);
              setIsCreatingCategory(true);
            }}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm transition-all flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>New Category</span>
          </button>
        </div>
      </div>

      {categorySubTab === 'categories' ? (
        <div className="space-y-6">
          {/* Excluded Defaults Notice if any */}
          {excludedList.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-slate-900/60 border border-amber-500/30 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>Excluded Default Categories ({excludedList.length})</span>
                </div>
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  Hidden from your budget and category selector. Incoming Plaid transactions in these categories default to Uncategorized.
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {excludedList.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center gap-2 pl-3 pr-2 py-1 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{cat.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRestoreSingleCategory(cat.id, cat.name)}
                      disabled={isSubmittingCat}
                      className="text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 text-[11px] font-semibold flex items-center gap-1 ml-1 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Categories Grid */}
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span>Active Categories</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  You can delete or hide any default category, or edit names, colors, and groups
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search categories..."
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  className="w-full bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {isLoadingCategories ? (
              <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                <span>Loading categories...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {categoriesList
                  .filter(
                    (c) =>
                      c.name.toLowerCase().includes(categorySearch.toLowerCase()) ||
                      c.group.toLowerCase().includes(categorySearch.toLowerCase())
                  )
                  .map((cat) => {
                    const txCount = transactions.filter((t) => {
                      const raw = (t.category || '').toLowerCase();
                      const display = getTransactionDisplayCategory(t).toLowerCase();
                      const target = cat.name.toLowerCase();
                      return raw === target || display === target;
                    }).length;

                    return (
                      <div
                        key={cat.id}
                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700/80 transition-all flex items-center justify-between group"
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-2">
                          <span
                            className="w-3.5 h-3.5 rounded-full flex-shrink-0 shadow-sm"
                            style={{ backgroundColor: cat.color }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                              <span className="truncate">{cat.name}</span>
                              {cat.isSystem ? (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700/60 font-normal">
                                  Default
                                </span>
                              ) : (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 font-normal">
                                  Custom
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span>{cat.group}</span>
                              <span>•</span>
                              <span>{txCount} tx{txCount === 1 ? '' : 's'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setCatNameInput(cat.name);
                              setCatGroupInput(cat.group);
                              setCatColorInput(cat.color);
                              setEditingCategory(cat);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            title="Edit category"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReassignTarget('Uncategorized');
                              setDeletingCategory(cat);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title={cat.isSystem ? 'Remove / Hide Default Category' : 'Delete Custom Category'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Auto-Categorization & Exclusion Rules + Learned Merchant Memory Rules */
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span>Auto-Categorization &amp; Budget Exclusion Rules</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Match transactions by keyword to automatically assign a category or exclude them from budgets.
                </p>
              </div>

              <button
                type="button"
                disabled={isApplyingRules || autoRulesList.length === 0}
                onClick={async () => {
                  try {
                    setIsApplyingRules(true);
                    const res = await fetch(`${API_BASE}/categories/rules/apply`, {
                      method: 'POST',
                      headers: getAuthHeaders(),
                      credentials: 'include',
                    });
                    if (res.ok) {
                      const json = await res.json();
                      setCatActionSuccess(
                        `Applied rules across existing transactions (${json.updatedCount ?? 0} updated).`,
                      );
                      setTimeout(() => setCatActionSuccess(null), 4000);
                      onRefreshData?.();
                    }
                  } finally {
                    setIsApplyingRules(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all cursor-pointer disabled:opacity-50 shrink-0 self-start sm:self-auto"
              >
                {isApplyingRules ? 'Applying...' : 'Apply Rules Now'}
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!ruleMatchValue.trim()) return;
                if (!ruleAssignCategory.trim() && !ruleExcludeFromBudget) return;
                try {
                  setIsSubmittingCat(true);
                  const res = await fetch(`${API_BASE}/categories/rules`, {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    credentials: 'include',
                    body: JSON.stringify({
                      matchField: ruleMatchField,
                      matchValue: ruleMatchValue.trim(),
                      assignCategory: ruleAssignCategory.trim() || undefined,
                      excludeFromBudget: ruleExcludeFromBudget,
                    }),
                  });
                  if (res.ok) {
                    setRuleMatchValue('');
                    setRuleAssignCategory('');
                    setRuleExcludeFromBudget(false);
                    setCatActionSuccess('Saved transaction rule.');
                    setTimeout(() => setCatActionSuccess(null), 3000);
                    await fetchCategoriesData();
                  }
                } finally {
                  setIsSubmittingCat(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800"
            >
              <select
                value={ruleMatchField}
                onChange={(e) => setRuleMatchField(e.target.value as TransactionRuleMatchField)}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
              >
                <option value="any">Merchant or Name contains</option>
                <option value="merchant">Merchant contains</option>
                <option value="name">Description contains</option>
              </select>
              <input
                type="text"
                required
                placeholder="e.g. COSTCO or VENMO"
                value={ruleMatchValue}
                onChange={(e) => setRuleMatchValue(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <select
                value={ruleAssignCategory}
                onChange={(e) => setRuleAssignCategory(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
              >
                <option value="">No category change</option>
                {categoriesList.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleExcludeFromBudget}
                    onChange={(e) => setRuleExcludeFromBudget(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-indigo-600"
                  />
                  <span>Exclude</span>
                </label>
                <button
                  type="submit"
                  disabled={isSubmittingCat}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Add Rule
                </button>
              </div>
            </form>

            {autoRulesList.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                No custom keyword rules yet.
              </div>
            ) : (
              <div className="space-y-2">
                {autoRulesList.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-[10px] uppercase font-semibold text-slate-500">
                        {rule.matchField}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white px-2 py-0.5 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        &quot;{rule.matchValue}&quot;
                      </span>
                      {rule.assignCategory && (
                        <span className="font-bold text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20">
                          → {rule.assignCategory}
                        </span>
                      )}
                      {rule.excludeFromBudget && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                          Exclude from budget
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`${API_BASE}/categories/rules/tx/${rule.id}`, {
                          method: 'DELETE',
                          headers: getAuthHeaders(),
                          credentials: 'include',
                        });
                        await fetchCategoriesData();
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Learned Merchant Memory Rules Section */}
          <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                <span>Learned Merchant Memory Rules</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                When you categorize a transaction and enable &quot;Apply to all&quot;, Lunaria saves a deterministic rule here. You can delete any rule below to reset behavior.
              </p>
            </div>
          </div>

          {rulesList.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/20">
              <Sliders className="w-6 h-6 text-slate-400 dark:text-slate-600 mx-auto" />
              <div className="font-semibold text-slate-700 dark:text-slate-400">No Custom Merchant Rules Yet</div>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                When you edit a transaction&apos;s category in Activity and check &quot;Rule: Apply to all transactions from this merchant&quot;, it will be listed here.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
              {rulesList.map((rule) => {
                const pattern = rule.merchantName || rule.transactionName || 'Unnamed Pattern';
                return (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700/80 transition-all text-xs"
                  >
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-semibold text-slate-900 dark:text-white px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        &quot;{pattern}&quot;
                      </span>
                      <span className="text-slate-500 font-medium">auto-maps to</span>
                      <span className="font-bold text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20">
                        {rule.category}
                      </span>
                      {rule.subCategory && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">({rule.subCategory})</span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id, pattern)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      title="Delete memory rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {deletingCategory && (
        <DeleteCategoryModal
          deletingCategory={deletingCategory}
          categoriesList={categoriesList}
          reassignTarget={reassignTarget}
          isSubmitting={isSubmittingCat}
          onReassignTargetChange={setReassignTarget}
          onConfirm={handleDeleteCategoryConfirm}
          onClose={() => setDeletingCategory(null)}
        />
      )}

      {(isCreatingCategory || editingCategory) && (
        <CategoryFormModal
          editingCategory={editingCategory}
          nameInput={catNameInput}
          groupInput={catGroupInput}
          colorInput={catColorInput}
          isSubmitting={isSubmittingCat}
          onNameChange={setCatNameInput}
          onGroupChange={setCatGroupInput}
          onColorChange={setCatColorInput}
          onSubmit={handleSaveCategory}
          onClose={() => {
            setIsCreatingCategory(false);
            setEditingCategory(null);
          }}
        />
      )}
    </div>
  );
};
