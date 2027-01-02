import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';

import { GlobalSearchService } from '../../../core/services/global-search.service';
import {
  GlobalSearchResult,
  GlobalSearchTeacherQuickView
} from './global-search.models';
import { GlobalSearchComponent } from './global-search.component';

describe('GlobalSearchComponent teacher quick view', () => {
  let fixture: ComponentFixture<GlobalSearchComponent>;
  let service: {
    getTeacherQuickView: ReturnType<typeof vi.fn>;
    getStudentQuickView: ReturnType<typeof vi.fn>;
    searchRecords: ReturnType<typeof vi.fn>;
    searchActions: ReturnType<typeof vi.fn>;
    searchPages: ReturnType<typeof vi.fn>;
  };

  const teacherResult = (id: number, title: string): GlobalSearchResult => ({
    type: 'teacher',
    id,
    title,
    icon: '♙',
    route: `/admin/teachers/${id}`
  });

  const teacherDetails = (
    id: number,
    name: string
  ): GlobalSearchTeacherQuickView => ({
    id,
    name,
    teacherNumber: `T-${id}`,
    email: `teacher${id}@example.com`,
    assignments: [],
    permissions: []
  });

  beforeEach(async () => {
    service = {
      getTeacherQuickView: vi.fn(() => of(null)),
      getStudentQuickView: vi.fn(() => of(null)),
      searchRecords: vi.fn(() => of([])),
      searchActions: vi.fn(() => []),
      searchPages: vi.fn(() => [])
    };

    await TestBed.configureTestingModule({
      imports: [GlobalSearchComponent],
      providers: [
        provideRouter([]),
        { provide: GlobalSearchService, useValue: service }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(GlobalSearchComponent);
    fixture.detectChanges();
  });

  it('loads the selected teacher by teacher ID without opening Student Quick View', () => {
    const expected = teacherDetails(42, 'Mira Shah');
    service.getTeacherQuickView.mockReturnValue(of(expected));

    fixture.componentInstance.selectResult(teacherResult(42, 'Mira Shah'));
    fixture.detectChanges();

    expect(service.getTeacherQuickView).toHaveBeenCalledWith(42);
    expect(service.getStudentQuickView).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-student-quick-view')).toBeNull();
    expect(fixture.nativeElement.querySelector('.teacher-panel-title')?.textContent.trim())
      .toBe('Mira Shah');
  });

  it('keeps the latest selected teacher when earlier responses arrive later', () => {
    const firstResponse = new Subject<GlobalSearchTeacherQuickView | null>();
    const secondResponse = new Subject<GlobalSearchTeacherQuickView | null>();
    service.getTeacherQuickView
      .mockReturnValueOnce(firstResponse)
      .mockReturnValueOnce(secondResponse);

    fixture.componentInstance.selectResult(teacherResult(10, 'Alex Kim'));
    fixture.componentInstance.selectResult(teacherResult(11, 'Alex Kumar'));

    secondResponse.next(teacherDetails(11, 'Alex Kumar'));
    secondResponse.complete();
    firstResponse.next(teacherDetails(10, 'Alex Kim'));
    firstResponse.complete();
    fixture.detectChanges();

    expect(service.getTeacherQuickView).toHaveBeenNthCalledWith(1, 10);
    expect(service.getTeacherQuickView).toHaveBeenNthCalledWith(2, 11);
    expect(fixture.nativeElement.querySelector('.teacher-panel-title')?.textContent.trim())
      .toBe('Alex Kumar');
  });

  it('shows an unavailable state without opening a student lookup', () => {
    service.getTeacherQuickView.mockReturnValue(of(null));

    fixture.componentInstance.selectResult(teacherResult(77, 'Jordan Lee'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Jordan Lee');
    expect(fixture.nativeElement.textContent).toContain('Teacher details unavailable');
    expect(service.getStudentQuickView).not.toHaveBeenCalled();
  });

  it('keeps student selections opening the existing Student Quick View', () => {
    fixture.componentInstance.selectResult({
      type: 'student',
      id: 23,
      title: 'Riya Patel',
      icon: '♙'
    });
    fixture.detectChanges();

    expect(service.getStudentQuickView).toHaveBeenCalledWith(23);
    expect(fixture.nativeElement.querySelector('app-student-quick-view')).not.toBeNull();
    expect(service.getTeacherQuickView).not.toHaveBeenCalled();
  });
});

describe('GlobalSearchComponent keyboard shortcut', () => {
  let fixture: ComponentFixture<GlobalSearchComponent>;
  let component: GlobalSearchComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GlobalSearchComponent],
      providers: [
        provideRouter([]),
        {
          provide: GlobalSearchService,
          useValue: {
            getTeacherQuickView: vi.fn(() => of(null)),
            getStudentQuickView: vi.fn(() => of(null)),
            searchRecords: vi.fn(() => of([])),
            searchActions: vi.fn(() => []),
            searchPages: vi.fn(() => [])
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(GlobalSearchComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('does not intercept Ctrl+K while typing in an unrelated control', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });

    input.dispatchEvent(event);

    expect(component.isOpen).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    input.remove();
  });

  it('does not open search during IME composition', () => {
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      isComposing: true,
      bubbles: true,
      cancelable: true
    });

    document.body.dispatchEvent(event);

    expect(component.isOpen).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('still opens from a non-editable part of the page', () => {
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });

    document.body.dispatchEvent(event);

    expect(component.isOpen).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });
});
