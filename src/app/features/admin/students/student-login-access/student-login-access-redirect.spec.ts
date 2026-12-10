import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { StudentLoginAccessRedirectComponent } from './student-login-access-redirect';

describe('StudentLoginAccessRedirectComponent', () => {
  let fixture: ComponentFixture<StudentLoginAccessRedirectComponent>;
  let router: { navigate: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    router = { navigate: vi.fn(() => Promise.resolve(true)) };

    await TestBed.configureTestingModule({
      imports: [StudentLoginAccessRedirectComponent],
      providers: [{ provide: Router, useValue: router }]
    }).compileComponents();

    fixture = TestBed.createComponent(StudentLoginAccessRedirectComponent);
    fixture.detectChanges();
  });

  it('redirects legacy bookmarks to the Academic workspace tab', () => {
    expect(router.navigate).toHaveBeenCalledWith(['/admin/academic'], {
      queryParams: { tab: 'student-login-access' },
      replaceUrl: true
    });
  });
});
