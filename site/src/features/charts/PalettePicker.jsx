/** PalettePicker.jsx – choose the chart colours (theme/palettes.js). Saved in this browser. */
import { PALETTES } from '../../theme/palettes.js';
import { useSettings } from '../../state/SettingsContext.jsx';

export default function PalettePicker() {
  const { paletteId, setPaletteId } = useSettings();
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label="Chart colours">
      <span className="hidden text-sm text-muted sm:inline">Chart colours</span>
      {PALETTES.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={paletteId === p.id}
          title={p.name}
          onClick={() => setPaletteId(p.id)}
          className={`flex size-8 items-center justify-center rounded-full border-2 transition cursor-pointer
            ${paletteId === p.id ? 'border-ink' : 'border-transparent hover:border-line-strong'}`}
        >
          <span className="flex size-6 overflow-hidden rounded-full">
            <span className="w-1/2" style={{ background: p.accent }} />
            <span className="w-1/2" style={{ background: p.series[1] }} />
          </span>
        </button>
      ))}
    </div>
  );
}
