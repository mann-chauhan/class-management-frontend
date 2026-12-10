import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DataTableComponent } from './data-table.component';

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
