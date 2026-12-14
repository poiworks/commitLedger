/**
 * palettes.js – the colour sets a user can pick for their charts.
 *
 * Each palette:
 *   id, name   shown in the picker
 *   series     colours for data, in order (bars, lines, slices…)
 *   accent     the one colour used to highlight (e.g. periods with a note)
 *   soft       a light tint of accent (backgrounds, "no note" bars)
 *
 * The site's own UI stays corporate blue (colors.css); only charts follow the
 * chosen palette. Add a palette by adding an object here – nothing else changes.
 */
export const PALETTES = [
  {
    id: 'corporate',
    name: 'Corporate blue',
    series: ['#1d4ed8', '#60a5fa', '#0f766e', '#f59e0b', '#64748b', '#93c5fd'],
    accent: '#1d4ed8',
    soft: '#bfd5fe',
  },
  {
    id: 'slate',
    name: 'Slate',
    series: ['#334155', '#64748b', '#0ea5e9', '#94a3b8', '#1e293b', '#cbd5e1'],
    accent: '#334155',
    soft: '#cbd5e1',
  },
  {
    id: 'teal',
    name: 'Teal',
    series: ['#0f766e', '#2dd4bf', '#1d4ed8', '#f59e0b', '#475569', '#99f6e4'],
    accent: '#0f766e',
    soft: '#b9ece4',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    series: ['#4338ca', '#818cf8', '#db2777', '#0891b2', '#64748b', '#c7d2fe'],
    accent: '#4338ca',
    soft: '#c7d2fe',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    series: ['#047857', '#34d399', '#1d4ed8', '#d97706', '#475569', '#a7f3d0'],
    accent: '#047857',
    soft: '#b7ebd3',
  },
];

export const DEFAULT_PALETTE = 'corporate';

export const paletteById = (id) => PALETTES.find((p) => p.id === id) || PALETTES[0];
