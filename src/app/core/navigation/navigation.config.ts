export type NavigationIcon =
    | 'dashboard'
    | 'chart-pie'
    | 'chart-column'
    | 'book-open'
    | 'wallet'
    | 'presentation'
    | 'users'
    | 'clipboard-check'
    | 'notebook'
    | 'calendar-check'
    | 'video'
    | 'calendar-clock'
    | 'megaphone'
    | 'database-download'
    | 'shield-user'
    | 'user-plus';

export interface NavigationItem {
    label: string;
    route: string;
    /** Existing text glyph retained for global search results. */
    icon: string;
    /** Consistent semantic SVG symbol used by the application sidebar. */
    sidebarIcon: NavigationIcon;
    requiredPermission?: string;
    badgeCount?: number;
}

export interface NavigationSection {
    title: string;
    items: NavigationItem[];
}

export const NAVIGATION_CONFIG: Record<string, NavigationSection[]> = {
    SUPER_ADMIN: [
        {
            title: 'MAIN',
            items: [
                {
                    label: 'Dashboard',
                    route: '/super-admin/dashboard',
                    icon: '⌂',
                    sidebarIcon: 'dashboard'
                }
            ]
        },
        {
            title: 'ACCESS',
            items: [
                {
                    label: 'Admins',
                    route: '/super-admin/admins',
                    icon: '♙',
                    sidebarIcon: 'shield-user'
                }
            ]
        },
        {
            title: 'INSTITUTION',
            items: [
                {
                    label: 'Data Export Requests',
                    route: '/super-admin/institution-data-exports',
                    icon: '⇩',
                    sidebarIcon: 'database-download',
                    badgeCount: 0
                }
            ]
        }
    ],

    ADMIN: [
        {
            title: 'MAIN',
            items: [
                {
                    label: 'Dashboard',
                    route: '/admin/dashboard',
                    icon: '⌂',
                    sidebarIcon: 'dashboard'
                }
            ]
        },
        {
            title: 'INSIGHTS',
            items: [
                {
                    label: 'Student Insights',
                    route: '/admin/insider/students',
                    icon: '◉',
                    sidebarIcon: 'chart-pie'
                },
                {
                    label: 'Fees Insights',
                    route: '/admin/fees-insider',
                    icon: '₹',
                    sidebarIcon: 'chart-column'
                }
            ]
        },
        {
            title: 'ACADEMICS',
            items: [
                {
                    label: 'Academic Management',
                    route: '/admin/academic',
                    icon: '▦',
                    sidebarIcon: 'book-open'
                },
                {
                    label: 'Exams & Marks',
                    route: '/admin/exams',
                    icon: '▤',
                    sidebarIcon: 'clipboard-check'
                },
                {
                    label: 'Assignments',
                    route: '/admin/assignments',
                    icon: '≡',
                    sidebarIcon: 'notebook'
                },
                {
                    label: 'Attendance',
                    route: '/admin/attendance',
                    icon: '✓',
                    sidebarIcon: 'calendar-check'
                }
            ]
        },
        {
            title: 'PEOPLE',
            items: [
                {
                    label: 'Teachers',
                    route: '/admin/teachers',
                    icon: '♙',
                    sidebarIcon: 'presentation'
                },
                {
                    label: 'Students',
                    route: '/admin/students',
                    icon: '♙',
                    sidebarIcon: 'users'
                }
            ]
        },
        {
            title: 'OPERATIONS',
            items: [
                {
                    label: 'Meetings',
                    route: '/admin/meetings',
                    icon: '◷',
                    sidebarIcon: 'video'
                },
                {
                    label: 'Leave Requests',
                    route: '/admin/leave',
                    icon: '▣',
                    sidebarIcon: 'calendar-clock'
                }
            ]
        },
        {
            title: 'FINANCE',
            items: [
                {
                    label: 'Fee Management',
                    route: '/admin/fees',
                    icon: '₹',
                    sidebarIcon: 'wallet'
                }
            ]
        },
        {
            title: 'INSTITUTION',
            items: [
                {
                    label: 'Advertisements',
                    route: '/admin/advertisements',
                    icon: '▤',
                    sidebarIcon: 'megaphone'
                },
                {
                    label: 'Institution Data Export',
                    route: '/admin/institution-data-exports',
                    icon: '⇩',
                    sidebarIcon: 'database-download'
                }
            ]
        }
    ],

    TEACHER: [
        {
            title: 'MAIN',
            items: [
                {
                    label: 'Dashboard',
                    route: '/teacher/dashboard',
                    icon: '⌂',
                    sidebarIcon: 'dashboard'
                }
            ]
        },
        {
            title: 'TEACHING',
            items: [
                {
                    label: 'Exams & Marks',
                    route: '/teacher/exams',
                    icon: '▤',
                    sidebarIcon: 'clipboard-check',
                    requiredPermission: 'EXAM_VIEW'
                },
                {
                    label: 'My Assignments',
                    route: '/teacher/assignments',
                    icon: '≡',
                    sidebarIcon: 'notebook',
                    requiredPermission: 'ASSIGNMENT_VIEW'
                },
                {
                    label: 'Students',
                    route: '/teacher/students',
                    icon: '♙',
                    sidebarIcon: 'users',
                    requiredPermission: 'STUDENT_VIEW_NAME'
                },
                {
                    label: 'Attendance',
                    route: '/teacher/attendance',
                    icon: '✓',
                    sidebarIcon: 'calendar-check',
                    requiredPermission: 'ATTENDANCE_VIEW'
                }
            ]
        },
        {
            title: 'STUDENT SUPPORT',
            items: [
                {
                    label: 'Leave Management',
                    route: '/teacher/leave',
                    icon: '▣',
                    sidebarIcon: 'calendar-clock'
                },
                {
                    label: 'Student Leave Reviews',
                    route: '/teacher/leave/review',
                    icon: '✓',
                    sidebarIcon: 'calendar-check',
                    requiredPermission: 'LEAVE_STUDENT_VIEW'
                }
            ]
        }
    ],

    STUDENT: [
        {
            title: 'MAIN',
            items: [
                {
                    label: 'Dashboard',
                    route: '/student/dashboard',
                    icon: '⌂',
                    sidebarIcon: 'dashboard'
                }
            ]
        },
        {
            title: 'MY LEARNING',
            items: [
                {
                    label: 'Assignments',
                    route: '/student/assignments',
                    icon: '≡',
                    sidebarIcon: 'notebook'
                },
                {
                    label: 'Exam Results',
                    route: '/student/exams',
                    icon: '▤',
                    sidebarIcon: 'clipboard-check'
                }
            ]
        },
        {
            title: 'MY ACCOUNT',
            items: [
                {
                    label: 'Attendance',
                    route: '/student/attendance',
                    icon: '✓',
                    sidebarIcon: 'calendar-check'
                },
                {
                    label: 'Fees',
                    route: '/student/fees',
                    icon: '₹',
                    sidebarIcon: 'wallet'
                },
                {
                    label: 'Leave Management',
                    route: '/student/leave',
                    icon: '▣',
                    sidebarIcon: 'calendar-clock'
                }
            ]
        }
    ]
};
