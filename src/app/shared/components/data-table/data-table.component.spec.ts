import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DataTableComponent } from './data-table.component';

describe('DataTableComponent calendar date formatting', () => {
  let component: DataTableComponent;

  beforeEach(() => {
    component = new DataTableComponent();
  });

  it('keeps an ISO LocalDate as a calendar day independent of process timezone', () => {
    expect(component.formatDateOnly('2026-10-16')).toBe('16 Oct 2026');
  });

  it('formats leap days and handles empty or invalid values without throwing', () => {
    expect(component.formatDateOnly('2024-02-29')).toBe('29 Feb 2024');
    expect(component.formatDateOnly('2023-02-29')).toBe('2023-02-29');
    expect(component.formatDateOnly('not-a-date')).toBe('not-a-date');
    expect(component.formatDateOnly(null)).toBe('');
    expect(component.formatDateOnly('')).toBe('');
  });

  it('preserves the existing date-time formatter for timestamp columns', () => {
    const timestamp = '2026-10-16T00:00:00Z';
    const expected = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true
    }).format(new Date(timestamp));
    expect(component.formatDateTime(timestamp)).toBe(expected);
  });

  it('renders date-only cells with the calendar formatter', async () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    fixture.componentInstance.columns = [
      { key: 'attendanceDate', label: 'Date', type: 'date-only' }
    ];
    fixture.componentInstance.data = [{ attendanceDate: '2026-10-16' }];
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('table.cms-data-table')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('16 Oct 2026');
    expect(fixture.nativeElement.textContent).not.toContain('5:30');
  });

  it('marks the empty table row so it is excluded from data striping', () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    fixture.componentInstance.columns = [{ key: 'name', label: 'Name' }];
    fixture.detectChanges();

    const table = fixture.nativeElement.querySelector('table.cms-data-table') as HTMLTableElement;
    expect(table).not.toBeNull();
    expect(table.querySelector('tbody > tr.cms-table-empty-row')).not.toBeNull();
  });

  it('announces loading and uses record-neutral selection labels', async () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    fixture.componentInstance.columns = [{ key: 'name', label: 'Name' }];
    fixture.componentRef.setInput('enableSelection', true);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    const loading = fixture.nativeElement.querySelector('.table-loading') as HTMLElement;
    expect(loading.getAttribute('role')).toBe('status');
    expect(loading.getAttribute('aria-live')).toBe('polite');
    expect(loading.getAttribute('aria-busy')).toBe('true');

    fixture.componentRef.setInput('loading', false);
    await fixture.whenStable();
    fixture.detectChanges();
    const selectAll = fixture.nativeElement.querySelector('.selection-header input') as HTMLInputElement;
    expect(selectAll.getAttribute('aria-label')).toBe('Select all visible rows');
  });

  it('gives section icon actions names that identify the section and action', () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    fixture.componentInstance.columns = [{ key: 'sections', label: 'Sections', type: 'sections' }];
    fixture.componentInstance.data = [{ sections: [{ id: 1, name: 'Blue' }] }];
    fixture.detectChanges();

    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.section-chip button')) as HTMLButtonElement[];
    expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
      'Edit section Blue',
      'Delete section Blue'
    ]);
  });

  it('marks selected records and their accessible row state when selection is enabled', async () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    fixture.componentInstance.columns = [{ key: 'name', label: 'Name' }];
    fixture.componentInstance.data = [{ id: 1, name: 'Asha' }, { id: 2, name: 'Ravi' }];
    fixture.componentInstance.enableSelection = true;
    fixture.componentInstance.selectedRowIds = [2];
    fixture.detectChanges();

    const rows = Array.from(fixture.nativeElement.querySelectorAll('tbody > tr')) as HTMLTableRowElement[];
    expect(rows[0].classList.contains('row-selected')).toBe(false);
    expect(rows[0].hasAttribute('aria-selected')).toBe(false);
    expect(rows[1].classList.contains('row-selected')).toBe(true);
    expect(rows[1].getAttribute('aria-selected')).toBe('true');
  });

  it('renders opt-in SVG action symbols and semantic row action tones', () => {
    const fixture = TestBed.createComponent(DataTableComponent);
    const component = fixture.componentInstance;
    component.columns = [{ key: 'name', label: 'Name' }];
    component.data = [{ id: 1, name: 'Asha', isActive: false }];
    component.showActions = true;
    component.rowActions = row => [{
      label: row.isActive ? 'Deactivate Student' : 'Activate Student',
      type: 'status',
      iconSymbol: row.isActive ? 'user-minus' : 'user-check',
      tone: row.isActive ? 'warning' : 'success'
    }];
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.action-menu-trigger') as HTMLButtonElement).click();
    fixture.detectChanges();

    const action = fixture.nativeElement.querySelector('.action-menu-item') as HTMLButtonElement;
    expect(action.textContent).toContain('Activate Student');
    expect(action.classList.contains('action-menu-item--success')).toBe(true);
    expect(action.querySelector('svg use')?.getAttribute('href')).toBe('#sidebar-icon-user-check');
  });
});

describe('DataTableComponent accessible sorting', () => {
  let fixture: ComponentFixture<DataTableComponent>;
  let component: DataTableComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DataTableComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(DataTableComponent);
    component = fixture.componentInstance;
    component.columns = [
      { key: 'name', label: 'Name', sortable: true },
      { key: 'status', label: 'Status' }
    ];
    component.data = [{ id: 1, name: 'Asha', status: 'Active' }];
    component.serverSideSorting = true;
    fixture.detectChanges();
  });

  it('uses a keyboard-focusable button and announces the active direction', () => {
    const sortChange = vi.fn();
    component.sortChange.subscribe(sortChange);

    let nameHeader = fixture.nativeElement.querySelector('th') as HTMLTableCellElement;
    const sortButton = nameHeader.querySelector('button') as HTMLButtonElement;
    expect(sortButton).not.toBeNull();
    expect(sortButton.type).toBe('button');
    expect(sortButton.tabIndex).toBe(0);
    expect(sortButton.getAttribute('aria-label')).toBe('Sort by Name');

    sortButton.click();
    fixture.detectChanges();
    nameHeader = fixture.nativeElement.querySelector('th') as HTMLTableCellElement;
    expect(nameHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(sortButton.getAttribute('aria-label')).toBe('Sort by Name, currently ascending');
    expect(sortChange).toHaveBeenLastCalledWith({ sortBy: 'name', sortDirection: 'asc' });

    sortButton.click();
    fixture.detectChanges();
    expect(nameHeader.getAttribute('aria-sort')).toBe('descending');
    expect(sortButton.getAttribute('aria-label')).toBe('Sort by Name, currently descending');

    sortButton.click();
    fixture.detectChanges();
    expect(nameHeader.hasAttribute('aria-sort')).toBe(false);
  });

  it('leaves non-sortable headings without an interactive control', () => {
    const statusHeader = fixture.nativeElement.querySelectorAll('th')[1] as HTMLTableCellElement;

    expect(statusHeader.querySelector('button')).toBeNull();
    expect(statusHeader.hasAttribute('aria-sort')).toBe(false);
  });
});
