import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { SearchableSelectorComponent } from './searchable-selector';

describe('Searchable selector', () => {
  let fixture: ComponentFixture<SearchableSelectorComponent>;
  let component: SearchableSelectorComponent;
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SearchableSelectorComponent], providers: [provideZonelessChangeDetection()] }).compileComponents();
    fixture = TestBed.createComponent(SearchableSelectorComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('label', 'Schools');
    fixture.componentRef.setInput('options', [{value:1,label:'Alpha School'}, {value:2,label:'Long Beta School Name'}, {value:3,label:'Gamma'}, {value:4,label:'Delta'}]);
    fixture.autoDetectChanges(); await fixture.whenStable();
    const panel = component.panel.nativeElement;
    Object.defineProperty(panel, 'showPopover', {value: vi.fn(), configurable:true});
    Object.defineProperty(panel, 'hidePopover', {value: vi.fn(), configurable:true});
  });
  afterEach(() => fixture.destroy());
  it('opens first click, toggles checkboxes without closing, and preserves selections through search', async () => {
    component.trigger.nativeElement.click(); await fixture.whenStable();
    expect(component.open).toBe(true);
    (fixture.nativeElement.querySelector('.option input') as HTMLInputElement).click(); await fixture.whenStable();
    expect(component.values).toEqual([1]); expect(component.open).toBe(true);
    const search = component.searchInput.nativeElement;
    search.value='BETA'; search.dispatchEvent(new Event('input')); await fixture.whenStable();
    expect(component.filtered.map(o=>o.value)).toEqual([2]); expect(component.values).toEqual([1]);
    expect(fixture.nativeElement.querySelector('.option').textContent).toContain('Long Beta');
  });
  it('supports all options, compact chips, accessible removal and unrestricted clear', async () => {
    component.show(); component.selectAll(); await fixture.whenStable();
    expect(component.values).toEqual([1,2,3,4]);
    expect(fixture.nativeElement.querySelector('.overflow').textContent).toContain('+2 more');
    (fixture.nativeElement.querySelector('[aria-label="Remove Alpha School"]') as HTMLButtonElement).click();
    expect(component.values).toEqual([2,3,4]);
    component.clear(); expect(component.values).toEqual([]);
  });
  it('single selection closes, Escape dismisses before the dialog, and outside clicks dismiss', async () => {
    fixture.componentRef.setInput('multiple',false); await fixture.whenStable();
    component.show(); component.select(2); expect(component.open).toBe(false); expect(component.values).toEqual([2]);
    component.show();
    const escape = new KeyboardEvent('keydown', {key:'Escape',cancelable:true,bubbles:true});
    component.searchInput.nativeElement.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true); expect(component.open).toBe(false);
    component.show(); document.body.dispatchEvent(new Event('pointerdown',{bubbles:true})); expect(component.open).toBe(false);
  });
  it('navigates options with arrows, chooses direction, and cleans listeners on destroy', async () => {
    vi.spyOn(component.trigger.nativeElement,'getBoundingClientRect').mockReturnValue({top:700,bottom:742,left:20,width:300} as DOMRect);
    component.show(); await fixture.whenStable();
    expect(component.top).toBeLessThan(700);
    component.searchInput.nativeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    expect(document.activeElement).toBe(component.optionInputs.first.nativeElement);
    const close = vi.spyOn(component,'close'); fixture.destroy();
    close.mockClear(); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); expect(close).not.toHaveBeenCalled();
  });
  it('disables loading controls and gives empty result feedback', async () => {
    fixture.componentRef.setInput('loading',true); await fixture.whenStable(); component.show(); expect(component.open).toBe(false);
    expect(component.trigger.nativeElement.disabled).toBe(true);
    fixture.componentRef.setInput('loading',false); await fixture.whenStable(); component.show();
    component.searchInput.nativeElement.value='missing'; component.searchInput.nativeElement.dispatchEvent(new Event('input')); await fixture.whenStable(); expect(fixture.nativeElement.textContent).toContain('No matching options');
  });
});
