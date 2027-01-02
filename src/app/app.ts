import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { ActionFeedbackHostComponent } from './shared/components/action-feedback/action-feedback-host.component';
import { ListNavigationContextService } from './core/services/list-navigation-context.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ActionFeedbackHostComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  // Subscribe before the initial route navigation so return transitions are observable.
  constructor() {
    inject(ListNavigationContextService);
  }
}
