import { SHEET_CLASS } from "./utils";
import { Check, X, type LucideIcon } from "lucide-react";

type TrackItem = { readonly id: number; readonly name: string; readonly lang: string };
export function TrackMenu({ label, icon: Icon, summary, items, activeId, offOption, open, highlighted, onToggle, onSelect, onClose }: {
  label: string;
  icon: LucideIcon;
  summary: string;
  items: readonly TrackItem[];
  activeId: number;
  offOption?: { id: number; label: string };
  open: boolean;
  highlighted: boolean;
  onToggle: () => void;
  onSelect: (id: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={onToggle} aria-label={label} className={`flex h-8 items-center gap-1 rounded-lg px-1.5 text-xs font-medium hover:bg-white/15 sm:px-2 ${open || highlighted ? "bg-white/15 text-amber-300" : ""}`}>
        <Icon className="size-4" />
        <span className="hidden md:inline">{summary}</span>
      </button>
      {open && (
        <div className={SHEET_CLASS}>
          <div className="mb-1 flex items-center justify-between px-2 py-1">
            <p className="text-[11px] font-semibold tracking-wider text-white/50 uppercase">{label}</p>
            <button type="button" onClick={onClose} className="sm:hidden" aria-label="Close">
              <X className="size-4 text-white/60" />
            </button>
          </div>
          {offOption && (
            <button type="button" onClick={() => onSelect(offOption.id)} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${activeId === offOption.id ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
              <span>{offOption.label}</span>
              {activeId === offOption.id && <Check className="size-3.5" />}
            </button>
          )}
          {items.map((item) => (
            <button key={item.id} type="button" onClick={() => onSelect(item.id)} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${item.id === activeId ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
              <span>{item.name}</span>
              {item.id === activeId ? <Check className="size-3.5" /> : item.lang && <span className="text-[10px] text-white/50 uppercase">{item.lang}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
