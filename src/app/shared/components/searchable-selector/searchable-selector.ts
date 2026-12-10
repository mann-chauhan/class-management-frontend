import { Component, Input, Output, EventEmitter, ElementRef, ViewChild, ViewChildren, QueryList, ChangeDetectorRef, inject, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';

export type SelectorValue = string | number | boolean;
export interface SelectorOption { value: SelectorValue; label: string; }

/** Popover stays in the browser top layer, including when hosted inside a native dialog. */
@Component({
  selector: 'app-searchable-selector', standalone: true, imports: [FormsModule],
  templateUrl: './searchable-selector.html', styleUrl: './searchable-selector.scss'
})
export class SearchableSelectorComponent implements OnDestroy {
  private static active?: SearchableSelectorComponent;
  private readonly cdr = inject(ChangeDetectorRef);
  @Input() label = '';
  @Input() placeholder = 'All options';
  @Input() options: SelectorOption[] = [];
  @Input() values: SelectorValue[] = [];
  @Input() multiple = true;
  @Input() disabled = false;
  @Input() loading = false;
  @Output() readonly valuesChange = new EventEmitter<SelectorValue[]>();
  @ViewChild('trigger') trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('panel') panel!: ElementRef<HTMLElement>;
  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;
  @ViewChildren('optionInput') optionInputs!: QueryList<ElementRef<HTMLInputElement>>;
  open = false;
  search = '';
  top = 0; left = 0; width = 0; height = 320;
  private listeners: (() => void)[] = [];
  get filtered() { const q = this.search.trim().toLocaleLowerCase(); return this.options.filter(o => o.label.toLocaleLowerCase().includes(q)); }
  get selected() { return this.options.filter(o => this.values.includes(o.value)); }
  toggle(): void { if (this.open) this.close(); else this.show(); }
  show(): void {
    if (this.disabled || this.loading) return;
    SearchableSelectorComponent.active?.close(false);
    SearchableSelectorComponent.active = this;
    this.search = ''; this.open = true;
    this.position();
    this.cdr.detectChanges();
    this.panel.nativeElement.showPopover();
    this.searchInput.nativeElement.focus();
    const listen = (target: EventTarget, name: string, handler: EventListener, capture = false) => {
      target.addEventListener(name, handler, capture);
      this.listeners.push(() => target.removeEventListener(name, handler, capture));
    };
    listen(document, 'pointerdown', (event: Event) => {
      const node = event.target as Node;
      if (!this.panel.nativeElement.contains(node) && !this.trigger.nativeElement.parentElement?.contains(node)) this.close(false);
    }, true);
    listen(document, 'keydown', (event: Event) => {
      const key = event as KeyboardEvent;
      if (key.key === 'Escape') { key.preventDefault(); key.stopImmediatePropagation(); this.close(); }
    }, true);
    listen(document, 'focusin', (event: Event) => {
      const node = event.target as Node;
      if (!this.panel.nativeElement.contains(node) && node !== this.trigger.nativeElement) this.close(false);
    });
    listen(window, 'resize', () => this.close());
    listen(document, 'scroll', (event: Event) => {
      if (event.target !== this.panel.nativeElement && !this.panel.nativeElement.contains(event.target as Node)) this.close(false);
    }, true);
    const dialog = this.trigger.nativeElement.closest('dialog');
    if (dialog) listen(dialog, 'close', () => this.close(false));
  }
  private position(): void {
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    this.height = Math.min(340, Math.max(120, Math.max(below, above)));
    this.width = Math.min(Math.max(rect.width, 260), window.innerWidth - 24);
    this.left = Math.max(12, Math.min(rect.left, window.innerWidth - this.width - 12));
    this.top = below >= Math.min(340, above) ? rect.bottom + 6 : Math.max(12, rect.top - this.height - 6);
  }
  close(restore = true): void {
    if (!this.open) return;
    this.open = false;
    this.panel.nativeElement.hidePopover();
    this.listeners.splice(0).forEach(remove => remove());
    if (SearchableSelectorComponent.active === this) SearchableSelectorComponent.active = undefined;
    this.search = '';
    if (restore) this.trigger.nativeElement.focus();
    this.cdr.markForCheck();
  }
  select(value: SelectorValue): void {
    if (this.disabled || this.loading) return;
    this.emit(this.multiple ? this.values.includes(value) ? this.values.filter(v => v !== value) : [...this.values, value] : [value]);
    if (!this.multiple) this.close();
  }
  remove(value: SelectorValue, event: Event): void { event.stopPropagation(); this.emit(this.values.filter(v => v !== value)); }
  selectAll(): void { this.emit(this.options.map(o => o.value)); }
  clear(): void { this.emit([]); if (!this.multiple) this.close(); }
  private emit(values: SelectorValue[]): void { this.values = values; this.valuesChange.emit([...values]); this.cdr.markForCheck(); }
  navigate(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const inputs = this.optionInputs.toArray();
    const index = inputs.findIndex(i => i.nativeElement === document.activeElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % inputs.length : (index <= 0 ? inputs.length - 1 : index - 1);
    inputs[next]?.nativeElement.focus();
  }
  ngOnDestroy(): void { this.close(false); }
}
