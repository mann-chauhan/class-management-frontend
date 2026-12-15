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

    expect(fixture.nativeElement.textContent).toContain('16 Oct 2026');
    expect(fixture.nativeElement.textContent).not.toContain('5:30');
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
