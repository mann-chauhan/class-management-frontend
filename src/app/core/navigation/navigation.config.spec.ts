import { NAVIGATION_CONFIG } from './navigation.config';

describe('NAVIGATION_CONFIG teacher permissions', () => {
  const teacherItems = () =>
    NAVIGATION_CONFIG['TEACHER'].flatMap(section => section.items);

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

describe('NAVIGATION_CONFIG admin meetings', () => {
  it('contains one admin Meetings entry without inventing a permission', () => {
    const items = NAVIGATION_CONFIG['ADMIN'].flatMap(section => section.items)
      .filter(item => item.route === '/admin/meetings');

    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Meetings');
    expect(items[0].requiredPermission).toBeUndefined();
  });
});

describe('NAVIGATION_CONFIG Student Login Access', () => {
  it('keeps Student Login Access out of the global sidebar for workspace navigation', () => {
    const academicItems = NAVIGATION_CONFIG['ADMIN']
      .find(section => section.title === 'ACADEMIC')?.items ?? [];
    const managementItems = NAVIGATION_CONFIG['ADMIN']
      .find(section => section.title === 'MANAGEMENT')?.items ?? [];

    expect(academicItems.some(item => item.route === '/admin/students/login-access')).toBe(false);
    expect(managementItems.some(item => item.route === '/admin/students/login-access'))
      .toBe(false);
    expect(NAVIGATION_CONFIG['TEACHER'].flatMap(section => section.items)
      .some(item => item.route === '/admin/students/login-access')).toBe(false);
    expect(NAVIGATION_CONFIG['STUDENT'].flatMap(section => section.items)
      .some(item => item.route === '/admin/students/login-access')).toBe(false);
  });
});

describe('NAVIGATION_CONFIG export review entry', () => {
  it('adds the Super Admin export queue with a pending-count badge slot', () => {
    const item = NAVIGATION_CONFIG['SUPER_ADMIN'].flatMap(section => section.items)
      .find(entry => entry.route === '/super-admin/institution-data-exports');
    expect(item?.label).toBe('Data Export Requests');
    expect(item?.badgeCount).toBe(0);
  });

  it('adds the institution export page to Admin management navigation', () => {
    const item = NAVIGATION_CONFIG['ADMIN'].flatMap(section => section.items)
      .find(entry => entry.route === '/admin/institution-data-exports');
    expect(item?.label).toBe('Institution Data Export');
  });
});
