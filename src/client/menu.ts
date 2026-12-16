/**
 * Start menu: continue the autosave, start a new simulation (crew size and
 * seed) or load a saved game. The base stays visible, paused, behind it.
 */

import { CREW_SIZES, makeConfig, missionConfig, missionDay } from '../engine/index.js';
import { AUTOSAVE_ID, deleteSave, listSaves, type MissionSetup, type SaveData } from './saves.js';

export interface MenuActions {
  start(setup: MissionSetup): void;
  load(save: SaveData): void;
  /** Present when a mission is running behind the menu. */
  resume: (() => void) | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

function saveLabel(s: SaveData): string {
  const day = Math.min(missionDay(s.tick) + 1, 365);
  return `Day ${day} · ${s.crewCount} crew · seed ${s.seed}`;
}

function dateLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export class Menu {
  private readonly root: HTMLElement;
  private readonly card: HTMLElement;
  private seedPrefill: number | null;

  constructor(
    parent: HTMLElement,
    private readonly actions: MenuActions,
    seedPrefill: number | null,
  ) {
    this.seedPrefill = seedPrefill;
    this.root = el('div', 'menu hidden');
    this.card = el('div', 'menu-card');
    this.root.append(this.card);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(): void {
    this.showHome();
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  /** Shows a message instead of the buttons (while a save is replayed). */
  busy(text: string): void {
    this.card.innerHTML = '';
    this.card.append(this.title(), el('p', 'menu-busy', text));
  }

  private title(): HTMLElement {
    const head = el('div', 'menu-head');
    head.append(el('h1', '', 'Lunar Station'), el('p', 'menu-sub', 'Keep a small lunar base and its crew alive for 365 days.'));
    return head;
  }

  private showHome(): void {
    this.card.innerHTML = '';
    this.card.append(this.title());
    const list = el('div', 'menu-buttons');
    if (this.actions.resume) {
      const resume = el('button', 'menu-btn primary', 'Resume');
      resume.onclick = () => this.actions.resume?.();
      list.append(resume);
    }
    const auto = listSaves().find((s) => s.id === AUTOSAVE_ID);
    if (auto && !this.actions.resume) {
      const cont = el('button', 'menu-btn primary');
      cont.append(el('span', '', 'Continue'), el('small', '', saveLabel(auto)));
      cont.onclick = () => this.actions.load(auto);
      list.append(cont);
    }
    const fresh = el('button', 'menu-btn', 'New simulation');
    fresh.onclick = () => this.showNew();
    const load = el('button', 'menu-btn', 'Load');
    load.onclick = () => this.showLoad();
    list.append(fresh, load);
    this.card.append(list);
  }

  private back(): HTMLButtonElement {
    const b = el('button', 'menu-back', '← Back');
    b.onclick = () => this.showHome();
    return b;
  }

  private showNew(): void {
    this.card.innerHTML = '';
    this.card.append(this.back(), el('h2', '', 'New simulation'));
    let crewCount: number = CREW_SIZES.min;

    const crewRow = el('div', 'menu-row');
    crewRow.append(el('span', 'label', 'Astronauts'));
    const seg = el('div', 'seg');
    const crewButtons: HTMLButtonElement[] = [];
    for (let n = CREW_SIZES.min; n <= CREW_SIZES.max; n++) {
      const b = el('button', '', String(n));
      b.onclick = () => {
        crewCount = n;
        refresh();
      };
      crewButtons.push(b);
      seg.append(b);
    }
    crewRow.append(seg);

    const seedRow = el('div', 'menu-row');
    seedRow.append(el('span', 'label', 'Seed'));
    const seedBox = el('div', 'seed-box');
    const seedInput = el('input');
    seedInput.type = 'number';
    seedInput.min = '0';
    seedInput.step = '1';
    seedInput.value = String(this.seedPrefill ?? randomSeed());
    const dice = el('button', '', '🎲');
    dice.title = 'Random seed';
    dice.onclick = () => {
      seedInput.value = String(randomSeed());
    };
    seedBox.append(seedInput, dice);
    seedRow.append(seedBox);

    const summary = el('div', 'menu-summary');
    const hint = el('p', 'hint', 'The seed sets the crew names and their daily variations. The same seed and the same decisions always give the same mission.');

    const start = el('button', 'menu-btn primary', 'Start mission');
    start.onclick = () => {
      const seed = Number.parseInt(seedInput.value, 10);
      if (!Number.isInteger(seed) || seed < 0) {
        seedInput.focus();
        return;
      }
      this.seedPrefill = null;
      this.actions.start({ seed, crewCount });
    };

    const refresh = (): void => {
      crewButtons.forEach((b, i) => b.classList.toggle('on', CREW_SIZES.min + i === crewCount));
      const c = makeConfig(missionConfig(crewCount));
      summary.innerHTML = '';
      const rows: [string, string][] = [
        ['Food', `${Math.round(c.stores.foodKg)} kg`],
        ['Drinking water', `${Math.round(c.water.initialPotableKg)} kg`],
        ['O₂ tank', `${Math.round(c.stores.o2TankKg)} kg`],
        ['Battery', `${Math.round(c.battery.capacityKWh)} kWh`],
        ['Solar arrays', `${Math.round(c.solar.areaM2)} m²`],
        ['Radiators', `${Math.round(c.thermal.radiatorAreaM2)} m²`],
      ];
      summary.append(el('h3', '', 'Starting supplies'));
      for (const [k, v] of rows) {
        const r = el('div', 'row');
        r.append(el('span', 'label', k), el('span', 'value', v));
        summary.append(r);
      }
    };
    refresh();
    this.card.append(crewRow, seedRow, summary, hint, start);
  }

  private showLoad(): void {
    this.card.innerHTML = '';
    this.card.append(this.back(), el('h2', '', 'Load'));
    const saves = listSaves();
    if (saves.length === 0) {
      this.card.append(el('p', 'hint', 'No saved game yet. Save from the Station window; the game also saves itself every simulated day.'));
      return;
    }
    const list = el('div', 'save-list');
    for (const s of saves) {
      const row = el('div', 'save-row');
      const info = el('div', 'save-info');
      info.append(el('span', 'save-name', s.id === AUTOSAVE_ID ? 'Autosave' : s.name), el('small', '', `${saveLabel(s)} · ${dateLabel(s.savedAt)}`));
      const load = el('button', '', 'Load');
      load.onclick = () => this.actions.load(s);
      const del = el('button', 'danger', 'Delete');
      del.onclick = () => {
        if (!window.confirm(`Delete "${s.id === AUTOSAVE_ID ? 'Autosave' : s.name}"?`)) return;
        deleteSave(s.id);
        this.showLoad();
      };
      row.append(info, load, del);
      list.append(row);
    }
    this.card.append(list);
  }
}
