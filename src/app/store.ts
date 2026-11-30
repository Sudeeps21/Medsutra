import { useEffect, useState } from 'react';
import fixture from '../fixtures/o2_low_purity.json';
import type { FaultTree, LangCode, Ticket } from '../types';

const TREES_KEY = 'medsutra.trees.v1';
const TICKETS_KEY = 'medsutra.tickets.v1';
const TAB_KEY = 'medsutra.tab.v1';
const LANG_KEY = 'medsutra.lang.v1';

const TREES_EVENT = 'medsutra:trees';
const TICKETS_EVENT = 'medsutra:tickets';

const seededFixture = fixture as FaultTree;

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function ensureSeeded(): void {
  if (!canUseStorage()) return;
  if (window.localStorage.getItem(TREES_KEY) === null) {
    window.localStorage.setItem(TREES_KEY, JSON.stringify([seededFixture]));
  }
}

export function loadTrees(): FaultTree[] {
  if (!canUseStorage()) return [seededFixture];
  ensureSeeded();
  try {
    const raw = window.localStorage.getItem(TREES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FaultTree[]) : [];
  } catch {
    return [];
  }
}

export function saveTree(tree: FaultTree): void {
  if (!canUseStorage()) return;
  const trees = loadTrees();
  const idx = trees.findIndex((t) => t.id === tree.id);
  const next = idx >= 0 ? trees.map((t, i) => (i === idx ? tree : t)) : [...trees, tree];
  window.localStorage.setItem(TREES_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(TREES_EVENT));
}

export function getTree(id: string): FaultTree | undefined {
  return loadTrees().find((t) => t.id === id);
}

export function deleteTree(id: string): void {
  if (!canUseStorage()) return;
  const next = loadTrees().filter((t) => t.id !== id);
  window.localStorage.setItem(TREES_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(TREES_EVENT));
}

export function resetDemoData(): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(TREES_KEY, JSON.stringify([seededFixture]));
  window.localStorage.setItem(TICKETS_KEY, JSON.stringify([]));
  window.dispatchEvent(new CustomEvent(TREES_EVENT));
  window.dispatchEvent(new CustomEvent(TICKETS_EVENT));
}

export function clearTreesForTest(): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(TREES_KEY, JSON.stringify([]));
  window.dispatchEvent(new CustomEvent(TREES_EVENT));
}

export function useTrees(): FaultTree[] {
  const [trees, setTrees] = useState<FaultTree[]>(() => loadTrees());

  useEffect(() => {
    const refresh = () => setTrees(loadTrees());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === TREES_KEY) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(TREES_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(TREES_EVENT, refresh);
    };
  }, []);

  return trees;
}

export function loadTickets(): Ticket[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(TICKETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Ticket[]) : [];
  } catch {
    return [];
  }
}

export function saveTicket(ticket: Ticket): void {
  if (!canUseStorage()) return;
  const tickets = loadTickets();
  const next = [ticket, ...tickets.filter((t) => t.ticket_id !== ticket.ticket_id)];
  window.localStorage.setItem(TICKETS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(TICKETS_EVENT));
}

export function useTickets(): Ticket[] {
  const [tickets, setTickets] = useState<Ticket[]>(() => loadTickets());

  useEffect(() => {
    const refresh = () => setTickets(loadTickets());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === TICKETS_KEY) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(TICKETS_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(TICKETS_EVENT, refresh);
    };
  }, []);

  return tickets;
}

export type AppTab = 'mobile' | 'capture' | 'field';

export function loadSavedTab(): AppTab {
  if (!canUseStorage()) return 'field';
  const v = window.localStorage.getItem(TAB_KEY);
  if (v === 'mobile' || v === 'capture' || v === 'field') return v;
  return 'field';
}

export function saveTab(tab: AppTab): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(TAB_KEY, tab);
}

export function loadSavedLang(): LangCode {
  if (!canUseStorage()) return 'en';
  const v = window.localStorage.getItem(LANG_KEY);
  const valid: LangCode[] = ['en', 'hi', 'ta', 'te', 'bn', 'mr', 'gu', 'kn', 'ml', 'pa', 'or', 'ur'];
  return valid.includes(v as LangCode) ? (v as LangCode) : 'en';
}

export function saveLang(lang: LangCode): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(LANG_KEY, lang);
}
