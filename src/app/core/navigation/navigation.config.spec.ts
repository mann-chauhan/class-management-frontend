import { NAVIGATION_CONFIG, type NavigationIcon } from './navigation.config';

describe('NAVIGATION_CONFIG teacher permissions', () => {
  const teacherItems = () => NAVIGATION_CONFIG['TEACHER'].flatMap(section => section.items);

  it('maps only the confirmed teacher navigation entries to permissions', () => {
    const permissionsByRoute = new Map(
      teacherItems().map(item => [item.route, item.requiredPermission])
    );

    expect(permissionsByRoute.get('/teacher/exams')).toBe('EXAM_VIEW');
    expect(permissionsByRoute.get('/teacher/assignments')).toBe('ASSIGNMENT_VIEW');
    expect(permissionsByRoute.get('/teacher/students')).toBe('STUDENT_VIEW_NAME');
    expect(permissionsByRoute.get('/teacher/attendance')).toBe('ATTENDANCE_VIEW');
    expect(permissionsByRoute.get('/teacher/leave/review')).toBe('LEAVE_STUDENT_VIEW');
  });

  it('keeps role-level teacher entries permission-free', () => {
    const permissionsByRoute = new Map(
      teacherItems().map(item => [item.route, item.requiredPermission])
    );

    expect(permissionsByRoute.get('/teacher/dashboard')).toBeUndefined();
    expect(permissionsByRoute.get('/teacher/leave')).toBeUndefined();
  });

  it('does not add permission metadata to non-teacher navigation', () => {
    const nonTeacherItems = [
      ...NAVIGATION_CONFIG['SUPER_ADMIN'].flatMap(section => section.items),
      ...NAVIGATION_CONFIG['ADMIN'].flatMap(section => section.items),
      ...NAVIGATION_CONFIG['STUDENT'].flatMap(section => section.items)
    ];

    expect(nonTeacherItems.every(item => !item.requiredPermission)).toBe(true);
  });
});

describe('NAVIGATION_CONFIG sidebar information architecture', () => {
  it('organizes Admin links into clear sections while preserving route destinations', () => {
    expect(NAVIGATION_CONFIG['ADMIN'].map(section => section.title)).toEqual([
      'MAIN', 'INSIGHTS', 'ACADEMICS', 'PEOPLE', 'OPERATIONS', 'FINANCE', 'INSTITUTION'
    ]);

    const routes = NAVIGATION_CONFIG['ADMIN'].flatMap(section =>
      section.items.map(item => item.route)
    );
    expect(routes).toEqual([
      '/admin/dashboard',
      '/admin/insider/students',
      '/admin/fees-insider',
      '/admin/academic',
      '/admin/exams',
      '/admin/assignments',
      '/admin/attendance',
      '/admin/teachers',
      '/admin/students',
      '/admin/meetings',
      '/admin/leave',
      '/admin/fees',
      '/admin/advertisements',
      '/admin/institution-data-exports'
    ]);
  });

  it('keeps the meetings route singular and permission-free', () => {
    const meetings = NAVIGATION_CONFIG['ADMIN'].flatMap(section => section.items)
      .filter(item => item.route === '/admin/meetings');

    expect(meetings).toHaveLength(1);
    expect(meetings[0].requiredPermission).toBeUndefined();
  });

  it('keeps Student Login Access out of global role navigation', () => {
    for (const sections of Object.values(NAVIGATION_CONFIG)) {
      expect(sections.flatMap(section => section.items)
        .some(item => item.route === '/admin/students/login-access')).toBe(false);
    }
  });

  it('assigns a supported semantic icon to every unique route', () => {
    const supportedIcons: NavigationIcon[] = [
      'dashboard', 'chart-pie', 'chart-column', 'book-open', 'wallet', 'presentation',
      'users', 'clipboard-check', 'notebook', 'calendar-check', 'video', 'calendar-clock',
      'megaphone', 'database-download', 'shield-user'
    ];

    for (const sections of Object.values(NAVIGATION_CONFIG)) {
      const items = sections.flatMap(section => section.items);
      expect(new Set(items.map(item => item.route)).size).toBe(items.length);
      expect(items.every(item => supportedIcons.includes(item.sidebarIcon))).toBe(true);
    }
  });
});

describe('NAVIGATION_CONFIG export review entry', () => {
  it('provides the Super Admin export queue and its pending-count slot', () => {
    const item = NAVIGATION_CONFIG['SUPER_ADMIN'].flatMap(section => section.items)
      .find(entry => entry.route === '/super-admin/institution-data-exports');
    expect(item?.label).toBe('Data Export Requests');
    expect(item?.sidebarIcon).toBe('database-download');
    expect(item?.badgeCount).toBe(0);
  });
});
