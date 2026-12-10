import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  standalone: true,
  template: ''
})
export class StudentLoginAccessRedirectComponent implements OnInit {
  private readonly router = inject(Router);

  ngOnInit(): void {
    void this.router.navigate(['/admin/academic'], {
      queryParams: { tab: 'student-login-access' },
      replaceUrl: true
    });
  }
}
