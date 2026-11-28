import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { CalendarDays, Check, ChevronDown, Search, X } from "lucide-react";
import { formatDate, parseDate, toIsoDate } from "./visitsUtils";

type VisitDatePickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  minDate?: Date;
  maxDate?: Date;
};

export function VisitDatePicker({
  label,
  value,
  onChange,
  minDate,
  maxDate,
}: VisitDatePickerProps) {
  return (
    <div className="visits-date-field">
      <span className="visits-field-label">{label}</span>
      <div className="visits-date-input-wrap">
        <DatePicker
          selected={parseDate(value)}
          onChange={(date: Date | null) => date && onChange(toIsoDate(date))}
          minDate={minDate}
          maxDate={maxDate}
          dateFormat="MMM d, yyyy"
          fixedHeight
          showPopperArrow={false}
          popperPlacement="bottom-start"
          calendarClassName={`visits-react-calendar ${
            label === "End date" ? "visits-end-calendar" : ""
          }`}
          customInput={
            <button
              type="button"
              className="visits-date-trigger-pro"
              aria-label={`Choose ${label.toLowerCase()}`}
            >
              <CalendarDays size={14} className="vdp-cal-icon" />
              <strong className="vdp-date-text">{formatDate(value)}</strong>
              <ChevronDown size={14} className="vdp-chevron" />
            </button>
          }
        />
      </div>
    </div>
  );
}

export type FilterSelectOption = string | { value: string; label: string };

type FilterSelectProps = {
  label: string;
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  defaultValue?: string;
  searchPlaceholder?: string;
};

export function FilterSelect({
  label,
  value,
  options,
  onChange,
  icon,
  defaultValue,
  searchPlaceholder,
}: FilterSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const normalizedOptions = useMemo(
    () =>
      options.map((opt) =>
        typeof opt === "string" ? { value: opt, label: opt } : opt
      ),
    [options]
  );

  const effectiveDefault = defaultValue ?? normalizedOptions[0]?.value ?? "";
  const isSelected = Boolean(
    value &&
      value !== effectiveDefault &&
      !value.toLowerCase().startsWith("all ")
  );

  const selectedLabel = useMemo(() => {
    const found = normalizedOptions.find((o) => o.value === value);
    return found ? found.label : value || effectiveDefault;
  }, [normalizedOptions, value, effectiveDefault]);

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return normalizedOptions;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return normalizedOptions.filter((opt) => {
      const hay = `${opt.label} ${opt.value}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [normalizedOptions, query]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent | TouchEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [open]);

  // Focus search input when menu opens and sync highlighted index to current selection
  useEffect(() => {
    if (open) {
      const idx = filteredOptions.findIndex((o) => o.value === value);
      setHighlightedIndex(idx >= 0 ? idx : 0);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Reset highlighted index when query changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex, open]);

  const handleSelectOption = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length > 0 ? (prev + 1) % filteredOptions.length : 0
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length > 0
          ? (prev - 1 + filteredOptions.length) % filteredOptions.length
          : 0
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target) {
        handleSelectOption(target.value);
        triggerRef.current?.focus();
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
      triggerRef.current?.focus();
    }
  };

  return (
    <div
      ref={containerRef}
      className={`visits-filter-field ${isSelected ? "filter-active" : ""} ${
        open ? "dropdown-open" : ""
      }`}
    >
      <span className="visits-field-label">{label}</span>
      <div className={`visits-select-wrapper ${icon ? "has-leading-icon" : ""}`}>
        {icon && (
          <span className="visits-select-leading-icon" aria-hidden="true">
            {icon}
          </span>
        )}

        <button
          ref={triggerRef}
          type="button"
          className="visits-searchable-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={label}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (!next) setQuery("");
              return next;
            });
          }}
          onKeyDown={handleTriggerKeyDown}
          title={selectedLabel}
        >
          <span className="visits-searchable-trigger-text">{selectedLabel}</span>
        </button>

        {isSelected && (
          <button
            type="button"
            className="visits-select-inline-clear"
            aria-label={`Reset ${label.toLowerCase()}`}
            title={`Reset ${label.toLowerCase()}`}
            onClick={(e) => {
              e.stopPropagation();
              handleSelectOption(effectiveDefault);
            }}
          >
            <X size={12} />
          </button>
        )}

        <ChevronDown
          size={14}
          className={`visits-select-chevron ${open ? "open" : ""}`}
          aria-hidden="true"
        />

        {open && (
          <div className="visits-searchable-menu" role="dialog" aria-label={`${label} options`}>
            <div className="visits-searchable-input-row">
              <Search size={13.5} className="visits-searchable-input-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={searchPlaceholder || `Search ${label.toLowerCase()}...`}
                aria-label={`Search ${label.toLowerCase()}`}
              />
              {query && (
                <button
                  type="button"
                  className="visits-searchable-input-clear"
                  onClick={() => {
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear dropdown search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div
              ref={listRef}
              className="visits-searchable-options-list"
              role="listbox"
              aria-label={label}
            >
              {filteredOptions.length === 0 ? (
                <div className="visits-searchable-empty">
                  No matching {label.toLowerCase()} found
                </div>
              ) : (
                filteredOptions.map((option, idx) => {
                  const active = option.value === value;
                  const highlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-option-index={idx}
                      className={`visits-searchable-option ${active ? "selected" : ""} ${
                        highlighted ? "highlighted" : ""
                      }`}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectOption(option.value)}
                    >
                      <span className="visits-searchable-option-label">{option.label}</span>
                      {active && <Check size={14} className="visits-searchable-option-check" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
