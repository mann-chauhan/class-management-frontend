import {
    ChangeDetectorRef,
    Component,
    OnDestroy,
    OnInit,
    inject
} from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { FormControl, FormsModule, Validators } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import {
    CategoryScale,
    Chart,
    ChartData,
    ChartOptions,
    LineController,
    LineElement,
    LinearScale,
    PointElement,
    Tooltip
} from 'chart.js';
import { BaseChartDirective } from 'ng2-charts';
import { ActivatedRoute, Router } from '@angular/router';
import { StudentDetails } from '../models/student.model';
import { StudentMarkResult, StudentService } from '../services/student.service';
import { Attendance, AttendanceStatus } from '../../attendance/models/attendance.model';
import { AttendanceService } from '../../attendance/services/attendance.service';
import { StudentFee } from '../../fees/models/student-fee.model';
import { FeePayment } from '../../fees/models/fee-payment.model';
import { StudentFeeService } from '../../fees/services/student-fee.service';
import { StudentForm } from '../student-form/student-form';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReceiptSettingsService } from '../../fees/services/receipt-settings.service';
import { AddPayment } from '../../fees/add-payment/add-payment';
import { FeeReceipt } from '../../fees/models/fee-receipt.model';
import { ReceiptService } from '../../fees/services/receipt.service';
import { ReceiptViewComponent } from '../../fees/receipt-view/receipt-view';
import { SchoolService } from '../../academic/schools/services/school.service';
import { SchoolOption } from '../../academic/schools/school.model';
import {
    CreateStudentSchoolPerformanceRequest,
    StudentSchoolPerformance,
    StudentSchoolPerformanceListOptions,
    StudentSchoolPerformanceSortDirection,
    StudentSchoolPerformanceSortField,
    StudentSchoolPerformanceSummary,
    UpdateStudentSchoolPerformanceRequest
} from '../models/student-school-performance.model';
import { StudentSchoolPerformanceService } from '../services/student-school-performance.service';
import { ActionFeedbackService } from '../../../../core/services/action-feedback.service';
import { InlineFeedbackComponent } from '../../../../shared/components/inline-feedback/inline-feedback.component';
import { ConfirmationDialogComponent } from '../../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SearchInputComponent } from '../../../../shared/components/search-input/search-input.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { StudentLoginAccessPanelComponent } from '../student-login-access/student-login-access-panel';
import { formatCalendarDate, parseCalendarDate } from '../../../../shared/utils/calendar-date';
import { formatMoneyInput, parseDecimalInput, parseMoneyInput } from '../../fees/utils/money-input';

type WorkspaceTab =
    | 'overview'
    | 'personal'
    | 'academic'
    | 'attendance'
    | 'fees'
    | 'marks'
    | 'school-performance';

interface FeePaymentProgress {
    paidPercent: number;
    paymentDiscountAmount: number;
    paymentDiscountPercent: number;
    remainingPercent: number;
}

type AttendanceDateFilterMode = 'all' | 'month' | 'range';
type AttendanceStatusFilter = 'ALL' | AttendanceStatus;
type AttendanceViewMode = 'list' | 'calendar';

interface AttendanceHistoryRow {
    record: Attendance;
    formattedDate: string;
    weekday: string;
}

interface AttendanceCalendarDay {
    key: string;
    date: string;
    day: number;
    inCurrentMonth: boolean;
    records: Attendance[];
    ariaLabel: string;
}

Chart.register(
    CategoryScale,
    LineController,
    LineElement,
    LinearScale,
    PointElement,
    Tooltip
);

@Component({
    selector: 'app-student-workspace',
    standalone: true,
    imports: [DecimalPipe, A11yModule, StudentForm, FormsModule, AddPayment, ReceiptViewComponent, InlineFeedbackComponent, ConfirmationDialogComponent, SearchInputComponent, StudentLoginAccessPanelComponent, PaginationComponent, BaseChartDirective],
    templateUrl: './student-workspace.html',
    styleUrl: './student-workspace.scss'
})
export class StudentWorkspace implements OnInit, OnDestroy {

    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly studentService = inject(StudentService);
    private readonly attendanceService = inject(AttendanceService);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly studentFeeService = inject(StudentFeeService);
    private readonly receiptService = inject(ReceiptService);
    private readonly receiptSettingsService = inject(ReceiptSettingsService);
    private readonly schoolService = inject(SchoolService);
    private readonly schoolPerformanceService = inject(StudentSchoolPerformanceService);
    private readonly feedbackService = inject(ActionFeedbackService);

    studentFee: StudentFee | null = null;
    feePayments: FeePayment[] = [];
    feePaymentsLoading = false;
    feePaymentsError = '';
    feePaymentPage = 1;
    feePaymentPageSize = 10;

    feesLoading = false;
    feesError = '';


    student: StudentDetails | null = null;

    institutionName = '';

    attendance: Attendance[] = [];
    attendanceLoading = false;
    attendanceError = '';
    attendanceDateFilterMode: AttendanceDateFilterMode = 'all';
    attendanceSelectedMonth = '';
    attendanceDateFrom = '';
    attendanceDateTo = '';
    attendanceStatusFilter: AttendanceStatusFilter = 'ALL';
    attendanceSortDirection: 'desc' | 'asc' = 'desc';
    attendanceViewMode: AttendanceViewMode = 'list';
    attendanceCalendarMonth = '';
    attendancePage = 0;
    attendancePageSize = 10;
    readonly attendancePageSizeOptions = [10, 25, 50] as const;
    attendanceFilteredRecords: Attendance[] = [];
    attendancePageRows: AttendanceHistoryRow[] = [];
    attendanceCalendarDays: AttendanceCalendarDay[] = [];
    attendanceCalendarWeeks: AttendanceCalendarDay[][] = [];
    attendanceFilterError = '';
    private attendanceDisplayById = new Map<number, Pick<AttendanceHistoryRow, 'formattedDate' | 'weekday'>>();

    marks: StudentMarkResult[] = [];
    marksLoading = false;
    marksError = '';
    marksPage = 0;
    marksTotalPages = 0;
    marksTotalElements = 0;
    marksLoaded = false;

    schoolPerformanceRecords: StudentSchoolPerformance[] = [];
    schoolPerformanceSummary: StudentSchoolPerformanceSummary | null = null;
    schoolPerformanceLoading = false;
    schoolPerformanceError = '';
    schoolPerformanceLoaded = false;
    schoolPerformancePage = 0;
    schoolPerformancePageSize = 10;
    readonly schoolPerformancePageSizeOptions = [10, 25, 50] as const;
    schoolPerformanceTotalPages = 0;
    schoolPerformanceTotalElements = 0;
    schoolPerformanceSchools: SchoolOption[] = [];
    schoolPerformanceSchoolsLoading = false;
    schoolPerformanceSearch = '';
    schoolPerformanceSchoolId: number | null = null;
    schoolPerformanceSortBy: StudentSchoolPerformanceSortField = 'examDate';
    schoolPerformanceSortDirection: StudentSchoolPerformanceSortDirection = 'desc';
    readonly schoolPerformanceSortOptions: ReadonlyArray<{
        value: StudentSchoolPerformanceSortField;
        label: string;
    }> = [
        { value: 'examDate', label: 'Exam date' },
        { value: 'examName', label: 'Exam name' },
        { value: 'maximumMarks', label: 'Maximum marks' },
        { value: 'obtainedMarks', label: 'Obtained marks' },
        { value: 'schoolName', label: 'School name' },
        { value: 'createdAt', label: 'Created date' },
        { value: 'updatedAt', label: 'Updated date' }
    ];
    readonly schoolPerformanceSortOrderOptions = [
        { value: 'examDate:desc', label: 'Latest examination first' },
        { value: 'examDate:asc', label: 'Oldest examination first' },
        { value: 'examName:asc', label: 'Examination name A–Z' },
        { value: 'examName:desc', label: 'Examination name Z–A' },
        { value: 'maximumMarks:desc', label: 'Maximum marks: highest first' },
        { value: 'maximumMarks:asc', label: 'Maximum marks: lowest first' },
        { value: 'obtainedMarks:desc', label: 'Obtained marks: highest first' },
        { value: 'obtainedMarks:asc', label: 'Obtained marks: lowest first' },
        { value: 'schoolName:asc', label: 'School name A–Z' },
        { value: 'schoolName:desc', label: 'School name Z–A' },
        { value: 'createdAt:desc', label: 'Recently recorded first' },
        { value: 'createdAt:asc', label: 'First recorded first' },
        { value: 'updatedAt:desc', label: 'Recently updated first' },
        { value: 'updatedAt:asc', label: 'First updated first' }
    ] as const;
    schoolPerformanceChartRecords: StudentSchoolPerformance[] = [];
    schoolPerformanceTrendRecords: StudentSchoolPerformance[] = [];
    schoolPerformanceChartTotalElements = 0;
    schoolPerformanceChartLoading = false;
    schoolPerformanceChartLoaded = false;
    schoolPerformanceChartError = '';
    schoolPerformanceFeaturedRecord: StudentSchoolPerformance | null = null;
    schoolPerformanceUndatedRecordCount = 0;
    schoolPerformanceInvalidChartRecordCount = 0;
    schoolPerformanceChartData: ChartData<'line'> = {
        labels: [],
        datasets: [{
            label: 'Examination score',
            data: [],
            borderColor: '#2563eb',
            backgroundColor: '#2563eb',
            pointBackgroundColor: '#2563eb',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 5,
            borderWidth: 2,
            tension: 0,
            fill: false
        }]
    };
    readonly schoolPerformanceChartOptions: ChartOptions<'line'> = {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { intersect: true, mode: 'nearest' },
        plugins: {
            legend: { display: false },
            tooltip: {
                callbacks: {
                    title: items => {
                        const record = this.schoolPerformanceTrendRecords[items[0]?.dataIndex ?? -1];
                        return record?.examName ?? 'Examination';
                    },
                    afterTitle: items => {
                        const record = this.schoolPerformanceTrendRecords[items[0]?.dataIndex ?? -1];
                        return record ? [
                            `School: ${record.schoolName}`,
                            `Date: ${this.formatSchoolPerformanceDate(record.examDate)}`
                        ] : [];
                    },
                    label: context => {
                        const record = this.schoolPerformanceTrendRecords[context.dataIndex];
                        return record ? [
                            `Marks: ${this.formatSchoolPerformanceNumber(record.obtainedMarks)} / ${this.formatSchoolPerformanceNumber(record.maximumMarks)}`,
                            `Score: ${this.formatSchoolPerformanceNumber(record.percentage)}%`
                        ] : '';
                    }
                }
            }
        },
        scales: {
            x: {
                grid: { display: false },
                ticks: { color: '#64748b', maxRotation: 0, autoSkip: true }
            },
            y: {
                min: 0,
                max: 100,
                ticks: {
                    color: '#64748b',
                    callback: value => `${value}%`
                },
                grid: { color: '#e8edf3' }
            }
        }
    };
    private schoolPerformanceRequestsInFlight = 0;
    private schoolPerformanceRecordsRequestSucceeded = false;
    private schoolPerformanceSummaryRequestSucceeded = false;
    private schoolPerformancePageCorrection: number | null = null;
    private schoolPerformanceRequestVersion = 0;
    private schoolPerformanceChartRequestVersion = 0;
    private schoolPerformanceHistoricalSchoolIds = new Set<number>();
    private schoolPerformanceSearchTimer: ReturnType<typeof setTimeout> | null = null;

    schoolPerformanceModalOpen = false;
    schoolPerformanceEditingRecord: StudentSchoolPerformance | null = null;
    schoolPerformanceSaving = false;
    schoolPerformanceDeletingId: number | null = null;
    schoolPerformanceDeleteDialogOpen = false;
    schoolPerformanceDeleteRecord: StudentSchoolPerformance | null = null;
    schoolPerformanceDeleteError = '';
    schoolPerformanceFormError = '';
    schoolPerformanceConflict = false;
    schoolPerformanceForm: {
        schoolId: number | null;
        examName: string;
        examDate: string | null;
        maximumMarks: number | null;
        obtainedMarks: number | null;
        version: number | null;
    } = this.emptySchoolPerformanceForm();

    loading = true;
    errorMessage = '';

    activeTab: WorkspaceTab = 'overview';

    studentId: number | null = null;
    private studentContextVersion = 0;
    editPopupOpen = false;
    addPaymentPopupOpen = false;
    downloadPopupOpen = false;

    paymentEditPopupOpen = false;
receiptPopupOpen = false;

editingPayment: FeePayment | null = null;
    selectedReceipt: FeeReceipt | null = null;

    ngOnDestroy(): void {
        this.clearSchoolPerformanceSearchTimer();
    }

paymentSaving = false;
paymentEditErrorMessage = '';

editPaymentType = 'INSTALLMENT';
editPaymentAmount: number | null = null;
editPaymentAmountInput = '';
editPaymentAmountError = '';
editDiscountType = 'NONE';
editDiscountValue: number | null = 0;
editDiscountValueInput = '0.00';
editDiscountValueError = '';
editPaymentMethod = 'CASH';
editPaymentDate = '';
editPaymentNotes = '';
editRevisionReason = '';

receiptLoading = false;
receiptErrorMessage = '';

    private readonly downloadSelectionStorageKey =
        'cms-student-report-download-selection';

    downloadOptions = {
        personal: false,
        academic: false,
        attendance: false,
        fees: false
    };

    rememberDownloadSelection = true;

    ngOnInit(): void {
        this.loadDownloadSelection();
        this.loadReceiptSettings();
        this.route.paramMap.subscribe(params => {
            this.initializeStudent(Number(params.get('id')));
        });
    }

    private initializeStudent(id: number): void {
        this.studentContextVersion += 1;
        this.resetStudentWorkspaceState();

        if (!Number.isFinite(id) || id <= 0) {
            this.loading = false;
            this.errorMessage = 'Invalid student ID.';
            return;
        }

        this.studentId = id;
        this.loadStudent(id, this.studentContextVersion);
    }

    private resetStudentWorkspaceState(): void {
        this.clearSchoolPerformanceSearchTimer();
        this.studentId = null;
        this.student = null;
        this.attendance = [];
        this.attendanceLoading = false;
        this.attendanceError = '';
        this.resetAttendanceHistoryState();
        this.marks = [];
        this.marksLoading = false;
        this.marksError = '';
        this.marksPage = 0;
        this.marksTotalPages = 0;
        this.marksTotalElements = 0;
        this.marksLoaded = false;
        this.studentFee = null;
        this.feePayments = [];
        this.feePaymentsLoading = false;
        this.feePaymentsError = '';
        this.feePaymentPage = 1;
        this.feePaymentPageSize = 10;
        this.feesLoading = false;
        this.feesError = '';
        this.schoolPerformanceRecords = [];
        this.schoolPerformanceSummary = null;
        this.schoolPerformanceLoading = false;
        this.schoolPerformanceError = '';
        this.schoolPerformanceLoaded = false;
        this.schoolPerformancePage = 0;
        this.schoolPerformancePageSize = 10;
        this.schoolPerformanceTotalPages = 0;
        this.schoolPerformanceTotalElements = 0;
        this.schoolPerformanceChartRecords = [];
        this.schoolPerformanceTrendRecords = [];
        this.schoolPerformanceChartTotalElements = 0;
        this.schoolPerformanceChartLoading = false;
        this.schoolPerformanceChartLoaded = false;
        this.schoolPerformanceChartError = '';
        this.schoolPerformanceFeaturedRecord = null;
        this.schoolPerformanceUndatedRecordCount = 0;
        this.schoolPerformanceInvalidChartRecordCount = 0;
        this.schoolPerformanceChartData = this.emptySchoolPerformanceChartData();
        this.schoolPerformanceSchools = [];
        this.schoolPerformanceSchoolsLoading = false;
        this.schoolPerformanceSearch = '';
        this.schoolPerformanceSchoolId = null;
        this.schoolPerformanceSortBy = 'examDate';
        this.schoolPerformanceSortDirection = 'desc';
        this.schoolPerformanceHistoricalSchoolIds.clear();
        this.schoolPerformanceRequestsInFlight = 0;
        this.schoolPerformanceRecordsRequestSucceeded = false;
        this.schoolPerformanceSummaryRequestSucceeded = false;
        this.schoolPerformancePageCorrection = null;
        this.schoolPerformanceRequestVersion += 1;
        this.schoolPerformanceChartRequestVersion += 1;
        this.schoolPerformanceModalOpen = false;
        this.schoolPerformanceEditingRecord = null;
        this.schoolPerformanceSaving = false;
        this.schoolPerformanceDeletingId = null;
        this.schoolPerformanceFormError = '';
        this.schoolPerformanceConflict = false;
        this.schoolPerformanceForm = this.emptySchoolPerformanceForm();
        this.activeTab = 'overview';
        this.loading = true;
        this.errorMessage = '';
    }

    private loadReceiptSettings(): void {
        this.receiptSettingsService.getSettings().subscribe({
            next: settings => {
                this.institutionName =
                    settings.institutionName?.trim() || '';

                this.cdr.detectChanges();
            },

            error: error => {
                console.error(
                    'Failed to load receipt settings:'
                );

                this.institutionName = '';
            }
        });
    }

    private loadStudent(id: number, contextVersion = this.studentContextVersion): void {
        this.loading = true;
        this.errorMessage = '';

        this.studentService.getStudentById(id).subscribe({
            next: response => {
                if (contextVersion !== this.studentContextVersion) {
                    return;
                }
                this.student = response.data;
                this.loading = false;
                this.loadFees();

                this.loadAttendance(id, contextVersion);

                this.cdr.detectChanges();
            },
            error: error => {
                if (contextVersion !== this.studentContextVersion) {
                    return;
                }
                console.error('Failed to load student workspace:');

                this.student = null;
                this.loading = false;
                this.errorMessage =
                    error?.error?.message ||
                    'Failed to load student details. Please try again.';

                this.cdr.detectChanges();
            }
        });
    }

    private loadAttendance(studentId: number, contextVersion = this.studentContextVersion): void {
        this.attendanceLoading = true;
        this.attendanceError = '';

        this.attendanceService
            .getAttendanceByStudent(studentId)
            .subscribe({
                next: response => {
                    if (contextVersion !== this.studentContextVersion) {
                        return;
                    }
                    this.attendance = response.data ?? [];
                    this.prepareAttendanceHistoryData();
                    this.attendanceLoading = false;
                    this.cdr.detectChanges();
                },
                error: error => {
                    if (contextVersion !== this.studentContextVersion) {
                        return;
                    }
                    console.error(
                        'Failed to load student attendance:'
                    );

                    this.attendance = [];
                    this.attendanceFilteredRecords = [];
                    this.attendancePageRows = [];
                    this.attendanceCalendarDays = [];
                    this.attendanceCalendarWeeks = [];
                    this.attendanceLoading = false;
                    this.attendanceError =
                        error?.error?.message ||
                        'Attendance information is unavailable.';

                    this.cdr.detectChanges();
                }
            });
    }
    get attendancePresentCount(): number {
        return this.attendance.filter(
            item => item.status === 'PRESENT'
        ).length;
    }

    get attendanceAbsentCount(): number {
        return this.attendance.filter(
            item => item.status === 'ABSENT'
        ).length;
    }

    get attendanceTotalCount(): number {
        return this.attendance.length;
    }

    get attendanceOtherCount(): number {
        return Math.max(
            this.attendanceTotalCount - this.attendancePresentCount - this.attendanceAbsentCount,
            0
        );
    }

    get attendancePercentage(): number {
        if (this.attendanceTotalCount === 0) {
            return 0;
        }

        return Math.round(
            (this.attendancePresentCount / this.attendanceTotalCount) * 100
        );
    }

    private resetAttendanceHistoryState(): void {
        this.attendanceDateFilterMode = 'all';
        this.attendanceSelectedMonth = '';
        this.attendanceDateFrom = '';
        this.attendanceDateTo = '';
        this.attendanceStatusFilter = 'ALL';
        this.attendanceSortDirection = 'desc';
        this.attendanceViewMode = 'list';
        this.attendanceCalendarMonth = '';
        this.attendancePage = 0;
        this.attendancePageSize = 10;
        this.attendanceFilteredRecords = [];
        this.attendancePageRows = [];
        this.attendanceCalendarDays = [];
        this.attendanceCalendarWeeks = [];
        this.attendanceFilterError = '';
        this.attendanceDisplayById.clear();
    }

    private prepareAttendanceHistoryData(): void {
        // The existing student endpoint returns the complete list, not a page.
        // Cache date labels once per response so filtering never reformats each row.
        this.attendanceDisplayById = new Map(this.attendance.map(record => [
            record.id,
            {
                formattedDate: formatCalendarDate(record.attendanceDate),
                weekday: this.formatAttendanceWeekday(record.attendanceDate)
            }
        ]));

        const monthValues = [...new Set(this.attendance
            .map(record => this.attendanceMonthForDate(record.attendanceDate))
            .filter((month): month is string => month !== null))]
            .sort((a, b) => b.localeCompare(a));
        if (!monthValues.includes(this.attendanceSelectedMonth)) {
            this.attendanceSelectedMonth = monthValues[0] ?? '';
        }
        if (!monthValues.includes(this.attendanceCalendarMonth)) {
            this.attendanceCalendarMonth = monthValues[0] ?? '';
        }
        this.refreshAttendanceHistory();
    }

    private formatAttendanceWeekday(value: string): string {
        const date = parseCalendarDate(value);
        return date
            ? new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date)
            : '—';
    }

    private attendanceMonthForDate(value: string): string | null {
        return parseCalendarDate(value) ? value.slice(0, 7) : null;
    }

    private formatAttendanceMonth(value: string): string {
        const [year, month] = value.split('-').map(Number);
        if (!year || !month) return value;
        return new Intl.DateTimeFormat('en-GB', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC'
        }).format(new Date(Date.UTC(year, month - 1, 1)));
    }

    private getAttendanceFilterError(): string {
        if (this.attendanceDateFilterMode !== 'range') return '';
        if (this.attendanceDateFrom && !parseCalendarDate(this.attendanceDateFrom)) {
            return 'Enter a valid start date.';
        }
        if (this.attendanceDateTo && !parseCalendarDate(this.attendanceDateTo)) {
            return 'Enter a valid end date.';
        }
        if (this.attendanceDateFrom && this.attendanceDateTo && this.attendanceDateFrom > this.attendanceDateTo) {
            return 'The start date must be on or before the end date.';
        }
        return '';
    }

    private matchesAttendanceFilters(record: Attendance): boolean {
        if (this.attendanceFilterError) return false;
        if (this.attendanceStatusFilter !== 'ALL' && record.status !== this.attendanceStatusFilter) {
            return false;
        }
        if (this.attendanceDateFilterMode === 'month') {
            return !!this.attendanceSelectedMonth && record.attendanceDate.startsWith(this.attendanceSelectedMonth);
        }
        if (this.attendanceDateFilterMode === 'range') {
            if (this.attendanceDateFrom && record.attendanceDate < this.attendanceDateFrom) return false;
            if (this.attendanceDateTo && record.attendanceDate > this.attendanceDateTo) return false;
        }
        return true;
    }

    private refreshAttendanceHistory(): void {
        this.attendanceFilterError = this.getAttendanceFilterError();
        this.attendanceFilteredRecords = this.attendance
            .filter(record => this.matchesAttendanceFilters(record))
            .sort((a, b) => {
                const dateOrder = a.attendanceDate.localeCompare(b.attendanceDate);
                if (dateOrder !== 0) return this.attendanceSortDirection === 'desc' ? -dateOrder : dateOrder;
                return this.attendanceSortDirection === 'desc' ? b.id - a.id : a.id - b.id;
            });

        const pageCount = Math.ceil(this.attendanceFilteredRecords.length / this.attendancePageSize);
        this.attendancePage = Math.min(this.attendancePage, Math.max(pageCount - 1, 0));
        const start = this.attendancePage * this.attendancePageSize;
        this.attendancePageRows = this.attendanceFilteredRecords
            .slice(start, start + this.attendancePageSize)
            .map(record => ({
                record,
                formattedDate: this.attendanceDisplayById.get(record.id)?.formattedDate ?? formatCalendarDate(record.attendanceDate),
                weekday: this.attendanceDisplayById.get(record.id)?.weekday ?? this.formatAttendanceWeekday(record.attendanceDate)
            }));
        this.buildAttendanceCalendar();
    }

    private buildAttendanceCalendar(): void {
        const [year, month] = this.attendanceCalendarMonth.split('-').map(Number);
        if (!year || !month) {
            this.attendanceCalendarDays = [];
            this.attendanceCalendarWeeks = [];
            return;
        }

        const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
        const leadingDays = (firstOfMonth.getUTCDay() + 6) % 7;
        const start = new Date(Date.UTC(year, month - 1, 1 - leadingDays));
        const recordsByDate = new Map<string, Attendance[]>();
        for (const record of this.attendanceFilteredRecords) {
            if (!record.attendanceDate.startsWith(this.attendanceCalendarMonth)) continue;
            const records = recordsByDate.get(record.attendanceDate) ?? [];
            records.push(record);
            recordsByDate.set(record.attendanceDate, records);
        }

        this.attendanceCalendarDays = Array.from({ length: 42 }, (_, index) => {
            const date = new Date(start);
            date.setUTCDate(start.getUTCDate() + index);
            const isoDate = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
            const inCurrentMonth = date.getUTCMonth() === month - 1;
            const records = inCurrentMonth ? recordsByDate.get(isoDate) ?? [] : [];
            const dateLabel = formatCalendarDate(isoDate);
            const statusText = records.length
                ? `${records.length} attendance record${records.length === 1 ? '' : 's'}: ${records.map(record => record.status === 'PRESENT' ? 'Present' : 'Absent').join(', ')}`
                : 'No recorded attendance';
            return {
                key: isoDate,
                date: isoDate,
                day: date.getUTCDate(),
                inCurrentMonth,
                records,
                ariaLabel: `${this.formatAttendanceWeekday(isoDate)}, ${dateLabel}: ${statusText}.`
            };
        });
        this.attendanceCalendarWeeks = Array.from({ length: 6 }, (_, week) =>
            this.attendanceCalendarDays.slice(week * 7, week * 7 + 7)
        );
    }

    onAttendanceDateFilterModeChange(value: string): void {
        if (value !== 'all' && value !== 'month' && value !== 'range') return;
        this.attendanceDateFilterMode = value;
        if (value === 'month' && this.attendanceSelectedMonth) {
            this.attendanceCalendarMonth = this.attendanceSelectedMonth;
        }
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendanceMonthChange(value: string): void {
        if (value !== '' && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || !parseCalendarDate(`${value}-01`))) return;
        this.attendanceSelectedMonth = value;
        if (this.attendanceViewMode === 'calendar' && value) this.attendanceCalendarMonth = value;
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendanceDateRangeChange(): void {
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendanceStatusChange(value: string): void {
        if (value !== 'ALL' && value !== 'PRESENT' && value !== 'ABSENT') return;
        this.attendanceStatusFilter = value;
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendanceSortChange(value: string): void {
        if (value !== 'desc' && value !== 'asc') return;
        this.attendanceSortDirection = value;
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendancePageSizeChange(value: number | string): void {
        const pageSize = Number(value);
        if (!this.attendancePageSizeOptions.includes(pageSize as 10 | 25 | 50)) return;
        this.attendancePageSize = pageSize;
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    onAttendancePageChange(pageOneBased: number): void {
        const pageCount = Math.ceil(this.attendanceFilteredRecords.length / this.attendancePageSize);
        const page = pageOneBased - 1;
        if (!Number.isInteger(page) || page < 0 || page >= pageCount) return;
        this.attendancePage = page;
        this.refreshAttendanceHistory();
    }

    setAttendanceViewMode(mode: string): void {
        if (mode !== 'list' && mode !== 'calendar') return;
        this.attendanceViewMode = mode;
        if (mode === 'calendar' && this.attendanceDateFilterMode === 'month' && this.attendanceSelectedMonth) {
            this.attendanceCalendarMonth = this.attendanceSelectedMonth;
        }
        this.refreshAttendanceHistory();
    }

    changeAttendanceCalendarMonth(offset: number): void {
        const [year, month] = this.attendanceCalendarMonth.split('-').map(Number);
        if (!year || !month || !Number.isInteger(offset)) return;
        const date = new Date(Date.UTC(year, month - 1 + offset, 1));
        this.attendanceCalendarMonth = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
        if (this.attendanceDateFilterMode === 'month') {
            this.attendanceSelectedMonth = this.attendanceCalendarMonth;
            this.attendancePage = 0;
        }
        this.refreshAttendanceHistory();
    }

    get attendanceCalendarTitle(): string {
        return this.attendanceCalendarMonth ? this.formatAttendanceMonth(this.attendanceCalendarMonth) : 'Attendance calendar';
    }

    get attendanceFiltersAreActive(): boolean {
        return this.attendanceDateFilterMode !== 'all' ||
            this.attendanceStatusFilter !== 'ALL' ||
            this.attendanceSortDirection !== 'desc';
    }

    resetAttendanceFilters(): void {
        this.attendanceDateFilterMode = 'all';
        this.attendanceDateFrom = '';
        this.attendanceDateTo = '';
        this.attendanceStatusFilter = 'ALL';
        this.attendanceSortDirection = 'desc';
        this.attendancePage = 0;
        this.refreshAttendanceHistory();
    }

    retryAttendance(): void {
        if (this.studentId !== null) this.loadAttendance(this.studentId);
    }

    get feePaymentProgress(): FeePaymentProgress | null {
        const fee = this.studentFee;
        if (!fee) {
            return null;
        }

        const { payableAmount, paidAmount, remainingAmount } = fee;
        if (
            ![payableAmount, paidAmount, remainingAmount].every(Number.isFinite) ||
            payableAmount <= 0 ||
            paidAmount < 0 ||
            remainingAmount < 0
        ) {
            return null;
        }

        // The fee-level discount is already reflected in payableAmount. The
        // remaining difference represents payment-level discounts/adjustments,
        // so it stays separate from the cash paid segment.
        const paymentDiscountAmount = payableAmount - paidAmount - remainingAmount;
        if (paymentDiscountAmount < -0.01) {
            return null;
        }

        const adjustedDiscountAmount = Math.max(paymentDiscountAmount, 0);
        return {
            paidPercent: (paidAmount / payableAmount) * 100,
            paymentDiscountAmount: adjustedDiscountAmount,
            paymentDiscountPercent: (adjustedDiscountAmount / payableAmount) * 100,
            remainingPercent: (remainingAmount / payableAmount) * 100
        };
    }

    get canAddPayment(): boolean {
        return Boolean(this.studentFee &&
            this.studentFee.status !== 'PAID' &&
            Number.isFinite(this.studentFee.remainingAmount) &&
            this.studentFee.remainingAmount > 0);
    }

    get pagedFeePayments(): FeePayment[] {
        const start = (this.feePaymentPage - 1) * this.feePaymentPageSize;
        return this.feePayments.slice(start, start + this.feePaymentPageSize);
    }

    setFeePaymentPageSize(value: string | number): void {
        const nextSize = Number(value);
        if ([10, 25, 50].includes(nextSize)) {
            this.feePaymentPageSize = nextSize;
            this.feePaymentPage = 1;
        }
    }

    retryFeePayments(): void {
        if (this.studentFee) this.loadFeePayments(this.studentFee.id);
    }

    formatFeeAmount(value: number | null | undefined): string {
        const amount = Number(value ?? 0);
        return new Intl.NumberFormat('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(Number.isFinite(amount) ? amount : 0);
    }

    formatFeeStatus(status: string | null | undefined): string {
        const labels: Record<string, string> = {
            PAID: 'Paid',
            REMAINING: 'Remaining',
            UNPAID: 'Unpaid'
        };
        return status ? labels[status] ?? this.humanizeFeeEnum(status) : 'Status not provided';
    }

    formatPaymentStatus(status: string | null | undefined): string {
        if (!status) return 'Status not provided';
        if (status === 'VERIFIED') return 'Verified';
        if (status === 'INVALID') return 'Invalidated';
        return this.humanizeFeeEnum(status);
    }

    paymentRevisionReason(payment: FeePayment): string | null {
        const reason = typeof payment.revisionReason === 'string'
            ? payment.revisionReason.trim()
            : '';
        return reason || null;
    }

    isValidPaymentReference(value: number | null | undefined): boolean {
        return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
    }

    formatFeeEnum(value: string | null | undefined): string {
        if (!value) return '—';
        const labels: Record<string, string> = {
            NONE: 'No discount',
            PERCENTAGE: 'Percentage',
            FIXED_AMOUNT: 'Fixed amount',
            INSTALLMENT: 'Installment',
            FULL_PAYMENT: 'Full payment'
        };
        return labels[value] ?? this.humanizeFeeEnum(value);
    }

    formatCalendarPaymentDate(value: string | null | undefined): string {
        return formatCalendarDate(value ?? '');
    }

    formatPaymentMethod(method: string | null | undefined): string {
        if (!method) return '—';
        const labels: Record<string, string> = {
            CASH: 'Cash',
            UPI: 'UPI',
            BANK_TRANSFER: 'Bank transfer',
            CARD: 'Card',
            CHEQUE: 'Cheque'
        };
        return labels[method] ?? this.humanizeFeeEnum(method);
    }

    paymentMethodIcon(method: string | null | undefined): string {
        const icons: Record<string, string> = {
            CASH: 'wallet',
            UPI: 'phone',
            BANK_TRANSFER: 'bank',
            CARD: 'credit-card',
            CHEQUE: 'receipt'
        };
        return icons[method ?? ''] ?? 'receipt';
    }

    private humanizeFeeEnum(value: string): string {
        return value.toLowerCase().split('_').map(part =>
            part ? `${part[0].toUpperCase()}${part.slice(1)}` : part
        ).join(' ');
    }

    setActiveTab(tab: WorkspaceTab): void {
        this.activeTab = tab;
        if (tab === 'marks' && !this.marksLoaded && !this.marksLoading) {
            this.loadMarks();
        }
        if (
            tab === 'school-performance'
        ) {
            this.loadSchoolPerformanceSchools();
            if (!this.schoolPerformanceLoaded && !this.schoolPerformanceLoading) {
                this.loadSchoolPerformance();
            }
        }
    }

    loadMarks(page = 0): void {
        if (!this.studentId) return;
        const contextVersion = this.studentContextVersion;
        const studentId = this.studentId;
        this.marksLoading = true;
        this.marksError = '';
        this.studentService.getStudentMarks(studentId, page).subscribe({
            next: response => {
                if (contextVersion !== this.studentContextVersion) {
                    return;
                }
                this.marks = response.data?.content ?? [];
                this.marksPage = response.data?.number ?? page;
                this.marksTotalPages = response.data?.totalPages ?? 0;
                this.marksTotalElements = response.data?.totalElements ?? 0;
                this.marksLoaded = true;
                this.marksLoading = false;
                this.cdr.detectChanges();
            },
            error: error => {
                if (contextVersion !== this.studentContextVersion) {
                    return;
                }
                this.marks = [];
                this.marksLoading = false;
                this.marksError = error?.error?.message ||
                    'Marks information is unavailable.';
                this.cdr.detectChanges();
            }
        });
    }

    retryMarks(): void { this.marksLoaded = false; this.loadMarks(this.marksPage); }

    marksPageChange(page: number): void {
        if (page < 0 || page >= this.marksTotalPages || page === this.marksPage) return;
        this.loadMarks(page);
    }

    loadSchoolPerformance(page = 0, correctOutOfRangePage = false): void {
        if (!this.studentId) {
            return;
        }

        const contextVersion = this.studentContextVersion;
        const requestVersion = ++this.schoolPerformanceRequestVersion;
        const studentId = this.studentId;

        this.schoolPerformanceLoading = true;
        this.schoolPerformanceError = '';

        const loadSummary = !this.schoolPerformanceSummary;
        const listOptions = this.schoolPerformanceListOptions();
        const hasListOptions = !!listOptions.search ||
            listOptions.schoolId !== null && listOptions.schoolId !== undefined ||
            listOptions.sortBy !== 'examDate' ||
            listOptions.sortDirection !== 'desc';
        const recordsRequest = hasListOptions
            ? this.schoolPerformanceService.list(studentId, page, this.schoolPerformancePageSize, listOptions)
            : this.schoolPerformanceService.list(studentId, page, this.schoolPerformancePageSize);
        const summaryRequest = loadSummary
            ? this.schoolPerformanceService.summary(studentId)
            : null;

        this.schoolPerformanceRequestsInFlight = summaryRequest ? 2 : 1;
        this.schoolPerformanceRecordsRequestSucceeded = false;
        this.schoolPerformanceSummaryRequestSucceeded = !loadSummary;

        if (!this.schoolPerformanceChartLoaded && !this.schoolPerformanceChartLoading) {
            this.loadSchoolPerformanceChart(studentId);
        }

        recordsRequest.subscribe({
            next: response => {
                if (
                    contextVersion !== this.studentContextVersion ||
                    requestVersion !== this.schoolPerformanceRequestVersion
                ) {
                    return;
                }
                const data = response.data;
                this.schoolPerformanceRecords = data?.content ?? [];
                this.schoolPerformancePage = data?.number ?? page;
                this.schoolPerformanceTotalPages = data?.totalPages ?? 0;
                this.schoolPerformanceTotalElements = data?.totalElements ?? 0;
                if (
                    correctOutOfRangePage &&
                    page > 0 &&
                    page >= (data?.totalPages ?? 0)
                ) {
                    this.schoolPerformancePageCorrection =
                        Math.max(0, (data?.totalPages ?? 0) - 1);
                }
                this.schoolPerformanceRecordsRequestSucceeded = true;
                this.finishSchoolPerformanceLoad(contextVersion, requestVersion);
            },
            error: error => {
                if (
                    contextVersion !== this.studentContextVersion ||
                    requestVersion !== this.schoolPerformanceRequestVersion
                ) {
                    return;
                }
                this.schoolPerformanceRecords = [];
                this.schoolPerformanceLoaded = false;
                this.schoolPerformanceError = error?.error?.message ||
                    'School performance information is unavailable.';
                this.finishSchoolPerformanceLoad(contextVersion, requestVersion);
            }
        });

        if (summaryRequest) {
            summaryRequest.subscribe({
                next: response => {
                    if (
                        contextVersion !== this.studentContextVersion ||
                        requestVersion !== this.schoolPerformanceRequestVersion
                    ) {
                        return;
                    }
                    this.schoolPerformanceSummary = response.data ?? null;
                    this.schoolPerformanceSummaryRequestSucceeded = true;
                    this.finishSchoolPerformanceLoad(contextVersion, requestVersion);
                },
                error: error => {
                    if (
                        contextVersion !== this.studentContextVersion ||
                        requestVersion !== this.schoolPerformanceRequestVersion
                    ) {
                        return;
                    }
                    this.schoolPerformanceSummary = null;
                    this.schoolPerformanceLoaded = false;
                    this.schoolPerformanceError = error?.error?.message ||
                        'School performance summary is unavailable.';
                    this.finishSchoolPerformanceLoad(contextVersion, requestVersion);
                }
            });
        }
    }

    private finishSchoolPerformanceLoad(
        contextVersion: number,
        requestVersion: number
    ): void {
        if (
            contextVersion !== this.studentContextVersion ||
            requestVersion !== this.schoolPerformanceRequestVersion
        ) {
            return;
        }
        this.schoolPerformanceRequestsInFlight -= 1;
        if (this.schoolPerformanceRequestsInFlight > 0) {
            return;
        }

        this.schoolPerformanceLoading = false;
        this.schoolPerformanceLoaded =
            this.schoolPerformanceRecordsRequestSucceeded &&
            this.schoolPerformanceSummaryRequestSucceeded;
        this.cdr.detectChanges();

        const correctedPage = this.schoolPerformancePageCorrection;
        this.schoolPerformancePageCorrection = null;
        if (this.schoolPerformanceLoaded && correctedPage !== null) {
            this.loadSchoolPerformance(correctedPage);
        }
    }

    retrySchoolPerformance(): void {
        if (this.schoolPerformanceLoading) return;
        this.schoolPerformanceLoaded = false;
        this.loadSchoolPerformance(this.schoolPerformancePage);
    }

    retrySchoolPerformanceChart(): void {
        if (!this.studentId || this.schoolPerformanceChartLoading) return;
        this.loadSchoolPerformanceChart(this.studentId);
    }

    private loadSchoolPerformanceChart(studentId: number): void {
        const contextVersion = this.studentContextVersion;
        const requestVersion = ++this.schoolPerformanceChartRequestVersion;
        this.schoolPerformanceChartLoading = true;
        this.schoolPerformanceChartError = '';

        this.schoolPerformanceService.list(studentId, 0, 50, {
            sortBy: 'examDate',
            sortDirection: 'desc'
        }).subscribe({
            next: response => {
                if (
                    contextVersion !== this.studentContextVersion ||
                    requestVersion !== this.schoolPerformanceChartRequestVersion
                ) {
                    return;
                }

                const data = response.data;
                this.setSchoolPerformanceChartRecords(
                    data?.content ?? [],
                    data?.totalElements ?? data?.content?.length ?? 0
                );
                this.schoolPerformanceChartLoaded = true;
                this.schoolPerformanceChartLoading = false;
                this.cdr.detectChanges();
            },
            error: error => {
                if (
                    contextVersion !== this.studentContextVersion ||
                    requestVersion !== this.schoolPerformanceChartRequestVersion
                ) {
                    return;
                }
                this.schoolPerformanceChartLoading = false;
                this.schoolPerformanceChartLoaded = false;
                this.schoolPerformanceChartError = error?.error?.message ||
                    'Historical examination data is unavailable.';
                this.cdr.detectChanges();
            }
        });
    }

    private setSchoolPerformanceChartRecords(
        records: StudentSchoolPerformance[],
        totalElements: number
    ): void {
        this.schoolPerformanceChartRecords = records;
        this.schoolPerformanceChartTotalElements = totalElements;
        this.schoolPerformanceUndatedRecordCount = records.filter(record =>
            !record.examDate || !parseCalendarDate(record.examDate)
        ).length;
        this.schoolPerformanceInvalidChartRecordCount = records.filter(record =>
            !this.isValidSchoolPerformanceScore(record)
        ).length;
        this.schoolPerformanceTrendRecords = records
            .filter(record =>
                !!record.examDate &&
                !!parseCalendarDate(record.examDate) &&
                this.isValidSchoolPerformanceScore(record)
            )
            .sort((left, right) => {
                const dateOrder = (left.examDate ?? '').localeCompare(right.examDate ?? '');
                return dateOrder || left.id - right.id;
            });
        this.schoolPerformanceFeaturedRecord =
            this.schoolPerformanceTrendRecords.at(-1) ??
            (records.length === 1 ? records[0] : null);
        this.schoolPerformanceChartData = {
            labels: this.schoolPerformanceTrendRecords.map(record =>
                this.formatSchoolPerformanceDate(record.examDate)
            ),
            datasets: [{
                label: 'Examination score',
                data: this.schoolPerformanceTrendRecords.map(record => record.percentage),
                borderColor: '#2563eb',
                backgroundColor: '#2563eb',
                pointBackgroundColor: '#2563eb',
                pointBorderColor: '#ffffff',
                pointBorderWidth: 2,
                pointRadius: 4,
                pointHoverRadius: 5,
                borderWidth: 2,
                tension: 0,
                fill: false
            }]
        };
    }

    private isValidSchoolPerformanceScore(record: StudentSchoolPerformance): boolean {
        return Number.isFinite(record.maximumMarks) &&
            record.maximumMarks > 0 &&
            Number.isFinite(record.obtainedMarks) &&
            record.obtainedMarks >= 0 &&
            record.obtainedMarks <= record.maximumMarks &&
            Number.isFinite(record.percentage) &&
            record.percentage >= 0 &&
            record.percentage <= 100;
    }

    private emptySchoolPerformanceChartData(): ChartData<'line'> {
        return {
            labels: [],
            datasets: [{
                label: 'Examination score',
                data: [],
                borderColor: '#2563eb',
                backgroundColor: '#2563eb',
                pointBackgroundColor: '#2563eb',
                pointBorderColor: '#ffffff',
                pointBorderWidth: 2,
                pointRadius: 4,
                pointHoverRadius: 5,
                borderWidth: 2,
                tension: 0,
                fill: false
            }]
        };
    }

    get schoolPerformanceVisualizationMode(): 'loading' | 'error' | 'empty' | 'trend' | 'single' | 'undated' {
        if (this.schoolPerformanceChartLoading) return 'loading';
        if (this.schoolPerformanceChartError) return 'error';
        if (!this.schoolPerformanceChartLoaded) return 'loading';
        if (this.schoolPerformanceChartTotalElements === 0) return 'empty';
        if (this.schoolPerformanceTrendRecords.length >= 2) return 'trend';
        if (this.schoolPerformanceFeaturedRecord) return 'single';
        return 'undated';
    }

    get schoolPerformanceChartRangeLabel(): string {
        if (this.schoolPerformanceChartTotalElements > 50) {
            return `Most recent 50 of ${this.schoolPerformanceChartTotalElements} examinations`;
        }
        return `All ${this.schoolPerformanceChartTotalElements} recorded examinations`;
    }

    get schoolPerformanceTrendAccessibleText(): string {
        return this.schoolPerformanceTrendRecords.map((record, index) =>
            `${index + 1}. ${record.examName}, ${record.schoolName}, ${this.formatSchoolPerformanceDate(record.examDate)}, ` +
            `${this.formatSchoolPerformanceNumber(record.obtainedMarks)} of ${this.formatSchoolPerformanceNumber(record.maximumMarks)} marks, ` +
            `${this.formatSchoolPerformanceNumber(record.percentage)} percent`
        ).join('. ');
    }

    get schoolPerformanceSortOrder(): string {
        return `${this.schoolPerformanceSortBy}:${this.schoolPerformanceSortDirection}`;
    }

    onSchoolPerformanceSortOrderChange(value: string): void {
        const [sortBy, direction] = value.split(':');
        const supportedSort = this.schoolPerformanceSortOptions.some(option => option.value === sortBy);
        if (!supportedSort || (direction !== 'asc' && direction !== 'desc')) return;
        if (sortBy === this.schoolPerformanceSortBy && direction === this.schoolPerformanceSortDirection) return;

        this.schoolPerformanceSortBy = sortBy as StudentSchoolPerformanceSortField;
        this.schoolPerformanceSortDirection = direction;
        this.clearSchoolPerformanceSearchTimer();
        this.reloadSchoolPerformanceFromFilters();
    }

    schoolPerformancePageSizeChange(pageSize: number | string): void {
        const nextSize = Number(pageSize);
        if (!this.schoolPerformancePageSizeOptions.includes(nextSize as 10 | 25 | 50) ||
            nextSize === this.schoolPerformancePageSize) {
            return;
        }
        this.schoolPerformancePageSize = nextSize;
        this.schoolPerformancePage = 0;
        this.loadSchoolPerformance(0);
    }

    formatSchoolPerformanceDate(value: string | null): string {
        return formatCalendarDate(value ?? '');
    }

    formatSchoolPerformanceNumber(value: number): string {
        return new Intl.NumberFormat('en-IN', {
            minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
            maximumFractionDigits: 2
        }).format(value);
    }

    get schoolPerformancePercentagePreview(): number | null {
        const maximumMinorUnits = this.schoolPerformanceMarksMinorUnits(this.schoolPerformanceForm.maximumMarks);
        const obtainedMinorUnits = this.schoolPerformanceMarksMinorUnits(this.schoolPerformanceForm.obtainedMarks);
        if (maximumMinorUnits === null || maximumMinorUnits <= 0 ||
            obtainedMinorUnits === null || obtainedMinorUnits > maximumMinorUnits) {
            return null;
        }

        const scaledNumerator = obtainedMinorUnits * 10_000;
        const hundredths = Math.floor(scaledNumerator / maximumMinorUnits);
        const remainder = scaledNumerator % maximumMinorUnits;
        const roundedHundredths = hundredths + (remainder * 2 >= maximumMinorUnits ? 1 : 0);
        return roundedHundredths / 100;
    }

    private schoolPerformanceMarksMinorUnits(value: number | null): number | null {
        const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(String(value));
        if (!match) return null;
        return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
    }

    get canSaveSchoolPerformance(): boolean {
        return !this.schoolPerformanceSaving &&
            !!this.studentId &&
            !this.validateSchoolPerformanceForm();
    }

    get schoolPerformanceDeleteMessage(): string {
        const record = this.schoolPerformanceDeleteRecord;
        if (!record) return 'This action cannot be undone.';
        const date = record.examDate ? this.formatSchoolPerformanceDate(record.examDate) : 'Date not recorded';
        return `Delete “${record.examName}” from ${record.schoolName} (${date})? This action cannot be undone.`;
    }

    onSchoolPerformanceSearch(search: string): void {
        const normalizedSearch = search.trim();
        this.schoolPerformanceSearch = normalizedSearch;
        this.clearSchoolPerformanceSearchTimer();
        if (!normalizedSearch) {
            this.reloadSchoolPerformanceFromFilters();
            return;
        }

        this.schoolPerformanceSearchTimer = setTimeout(() => {
            this.schoolPerformanceSearchTimer = null;
            this.reloadSchoolPerformanceFromFilters();
        }, 300);
    }

    onSchoolPerformanceSchoolChange(schoolId: number | string | null): void {
        const nextSchoolId = schoolId === '' || schoolId === null
            ? null
            : Number(schoolId);
        const normalizedSchoolId = nextSchoolId !== null &&
            Number.isInteger(nextSchoolId) && nextSchoolId > 0
            ? nextSchoolId
            : null;

        if (normalizedSchoolId === this.schoolPerformanceSchoolId) return;

        this.schoolPerformanceSchoolId = normalizedSchoolId;
        this.clearSchoolPerformanceSearchTimer();
        this.reloadSchoolPerformanceFromFilters();
    }

    onSchoolPerformanceSortChange(): void {
        this.clearSchoolPerformanceSearchTimer();
        this.reloadSchoolPerformanceFromFilters();
    }

    clearSchoolPerformanceFilters(): void {
        if (!this.schoolPerformanceHasActiveFilters &&
            this.schoolPerformanceSortBy === 'examDate' &&
            this.schoolPerformanceSortDirection === 'desc') {
            return;
        }

        this.schoolPerformanceSearch = '';
        this.schoolPerformanceSchoolId = null;
        this.schoolPerformanceSortBy = 'examDate';
        this.schoolPerformanceSortDirection = 'desc';
        this.clearSchoolPerformanceSearchTimer();
        this.reloadSchoolPerformanceFromFilters();
    }

    get schoolPerformanceHasActiveFilters(): boolean {
        return !!this.schoolPerformanceSearch ||
            this.schoolPerformanceSchoolId !== null;
    }

    get schoolPerformanceFilterSchools(): SchoolOption[] {
        return this.schoolPerformanceSchools.filter(school =>
            !this.schoolPerformanceHistoricalSchoolIds.has(school.id)
        );
    }

    private reloadSchoolPerformanceFromFilters(): void {
        if (!this.studentId) return;

        this.schoolPerformancePage = 0;
        this.schoolPerformanceTotalPages = 0;
        this.schoolPerformanceTotalElements = 0;
        this.schoolPerformanceRecords = [];
        this.schoolPerformanceLoaded = false;
        this.schoolPerformancePageCorrection = null;
        this.loadSchoolPerformance(0);
    }

    private schoolPerformanceListOptions(): StudentSchoolPerformanceListOptions {
        return {
            search: this.schoolPerformanceSearch,
            schoolId: this.schoolPerformanceSchoolId,
            sortBy: this.schoolPerformanceSortBy,
            sortDirection: this.schoolPerformanceSortDirection
        };
    }

    private clearSchoolPerformanceSearchTimer(): void {
        if (this.schoolPerformanceSearchTimer !== null) {
            clearTimeout(this.schoolPerformanceSearchTimer);
            this.schoolPerformanceSearchTimer = null;
        }
    }

    schoolPerformancePageChange(page: number): void {
        if (
            page < 0 ||
            page >= this.schoolPerformanceTotalPages ||
            page === this.schoolPerformancePage ||
            this.schoolPerformanceLoading
        ) {
            return;
        }

        this.loadSchoolPerformance(page);
    }

    openSchoolPerformanceTab(): void {
        this.setActiveTab('school-performance');
    }

    openAddSchoolPerformance(): void {
        this.schoolPerformanceEditingRecord = null;
        this.schoolPerformanceForm = this.emptySchoolPerformanceForm();
        this.schoolPerformanceForm.schoolId = this.student?.schoolId ?? null;
        this.schoolPerformanceFormError = '';
        this.schoolPerformanceConflict = false;
        this.schoolPerformanceModalOpen = true;
        this.loadSchoolPerformanceSchools();
        this.cdr.detectChanges();
    }

    openEditSchoolPerformance(record: StudentSchoolPerformance): void {
        this.schoolPerformanceEditingRecord = record;
        this.schoolPerformanceForm = {
            schoolId: record.schoolId,
            examName: record.examName,
            examDate: record.examDate,
            maximumMarks: record.maximumMarks,
            obtainedMarks: record.obtainedMarks,
            version: record.version
        };
        this.schoolPerformanceFormError = '';
        this.schoolPerformanceConflict = false;
        this.schoolPerformanceModalOpen = true;
        this.loadSchoolPerformanceSchools(record);
        this.cdr.detectChanges();
    }

    closeSchoolPerformanceModal(): void {
        if (this.schoolPerformanceSaving) {
            return;
        }

        this.schoolPerformanceModalOpen = false;
        this.schoolPerformanceEditingRecord = null;
        this.schoolPerformanceFormError = '';
        this.schoolPerformanceConflict = false;
        this.cdr.detectChanges();
    }

    saveSchoolPerformance(): void {
        this.schoolPerformanceFormError = '';
        this.schoolPerformanceConflict = false;

        const validationError = this.validateSchoolPerformanceForm();
        if (validationError || !this.studentId) {
            this.schoolPerformanceFormError = validationError || 'Student could not be identified.';
            this.cdr.detectChanges();
            return;
        }

        const request: CreateStudentSchoolPerformanceRequest = {
            schoolId: Number(this.schoolPerformanceForm.schoolId),
            examName: this.schoolPerformanceForm.examName.trim(),
            examDate: this.schoolPerformanceForm.examDate || null,
            maximumMarks: Number(this.schoolPerformanceForm.maximumMarks),
            obtainedMarks: Number(this.schoolPerformanceForm.obtainedMarks)
        };

        this.schoolPerformanceSaving = true;
        const request$ = this.schoolPerformanceEditingRecord
            ? this.schoolPerformanceService.update(
                this.studentId,
                this.schoolPerformanceEditingRecord.id,
                {
                    ...request,
                    version: Number(this.schoolPerformanceForm.version)
                } satisfies UpdateStudentSchoolPerformanceRequest
            )
            : this.schoolPerformanceService.create(this.studentId, request);

        request$.subscribe({
            next: () => {
                this.schoolPerformanceSaving = false;
                this.closeSchoolPerformanceModal();
                this.refreshSchoolPerformance();
                this.feedbackService.show({ kind: 'success', message: 'School performance saved successfully.' });
            },
            error: error => {
                this.schoolPerformanceSaving = false;
                if (error?.status === 409) {
                    this.schoolPerformanceConflict = true;
                    this.schoolPerformanceFormError =
                        'This record was changed by another request. Reload it before saving again.';
                } else {
                    this.schoolPerformanceFormError = error?.error?.message ||
                        'Failed to save school performance record.';
                }
                this.cdr.detectChanges();
            }
        });
    }

    deleteSchoolPerformance(record: StudentSchoolPerformance): void {
        if (!this.studentId || this.schoolPerformanceDeletingId !== null || this.schoolPerformanceDeleteDialogOpen) {
            return;
        }
        this.schoolPerformanceDeleteRecord = record;
        this.schoolPerformanceDeleteError = '';
        this.schoolPerformanceDeleteDialogOpen = true;
        this.cdr.detectChanges();
    }

    cancelDeleteSchoolPerformance(): void {
        if (this.schoolPerformanceDeletingId !== null) return;
        this.schoolPerformanceDeleteDialogOpen = false;
        this.schoolPerformanceDeleteRecord = null;
        this.schoolPerformanceDeleteError = '';
        this.cdr.detectChanges();
    }

    confirmDeleteSchoolPerformance(): void {
        if (!this.studentId || !this.schoolPerformanceDeleteRecord || this.schoolPerformanceDeletingId !== null) return;
        const record = this.schoolPerformanceDeleteRecord;
        this.schoolPerformanceDeletingId = record.id;
        this.schoolPerformanceDeleteError = '';
        this.schoolPerformanceService.delete(this.studentId, record.id).subscribe({
            next: () => {
                this.schoolPerformanceDeletingId = null;
                this.schoolPerformanceDeleteDialogOpen = false;
                this.schoolPerformanceDeleteRecord = null;
                this.refreshSchoolPerformance(true);
                this.feedbackService.show({ kind: 'success', message: 'School performance record deleted successfully.' });
            },
            error: error => {
                this.schoolPerformanceDeletingId = null;
                this.schoolPerformanceDeleteError = error?.error?.message ||
                    'Failed to delete school performance record.';
                this.cdr.detectChanges();
            }
        });
    }

    reloadSchoolPerformanceAfterConflict(): void {
        this.closeSchoolPerformanceModal();
        this.schoolPerformanceLoaded = false;
        this.loadSchoolPerformance(this.schoolPerformancePage);
    }

    private refreshSchoolPerformance(afterDelete = false): void {
        this.schoolPerformanceSummary = null;
        this.schoolPerformanceLoaded = false;
        this.schoolPerformancePageCorrection = null;
        this.schoolPerformanceChartRequestVersion += 1;
        this.schoolPerformanceChartLoading = false;
        this.schoolPerformanceChartLoaded = false;
        this.schoolPerformanceChartError = '';
        this.schoolPerformanceChartRecords = [];
        this.schoolPerformanceTrendRecords = [];
        this.schoolPerformanceChartTotalElements = 0;
        this.schoolPerformanceFeaturedRecord = null;
        this.schoolPerformanceChartData = this.emptySchoolPerformanceChartData();
        this.loadSchoolPerformance(this.schoolPerformancePage, afterDelete);
    }

    private loadSchoolPerformanceSchools(record?: StudentSchoolPerformance): void {
        if (this.schoolPerformanceSchoolsLoading || this.schoolPerformanceSchools.length > 0) {
            this.addHistoricalSchoolOption(record);
            return;
        }

        this.schoolPerformanceSchoolsLoading = true;
        this.loadSchoolPerformanceSchoolPage(0, [], record);
    }

    private loadSchoolPerformanceSchoolPage(
        page: number,
        loaded: SchoolOption[],
        record?: StudentSchoolPerformance
    ): void {
        this.schoolService.getActiveSchools(page, 20).subscribe({
            next: response => {
                const data = response.data;
                const schools = [
                    ...loaded,
                    ...(data?.content ?? [])
                ];

                if (page + 1 < (data?.totalPages ?? 0)) {
                    this.loadSchoolPerformanceSchoolPage(page + 1, schools, record);
                    return;
                }

                this.schoolPerformanceSchools = schools;
                this.addHistoricalSchoolOption(record);
                this.schoolPerformanceSchoolsLoading = false;
                this.cdr.detectChanges();
            },
            error: error => {
                this.schoolPerformanceSchoolsLoading = false;
                this.schoolPerformanceFormError = error?.error?.message ||
                    'Failed to load active school options.';
                this.cdr.detectChanges();
            }
        });
    }

    private addHistoricalSchoolOption(record?: StudentSchoolPerformance): void {
        if (!record || this.schoolPerformanceSchools.some(school => school.id === record.schoolId)) {
            return;
        }

        this.schoolPerformanceHistoricalSchoolIds.add(record.schoolId);
        this.schoolPerformanceSchools = [
            ...this.schoolPerformanceSchools,
            {
                id: record.schoolId,
                name: `${record.schoolName} (Historical)`,
                code: ''
            }
        ];
    }

    private emptySchoolPerformanceForm(): {
        schoolId: number | null;
        examName: string;
        examDate: string | null;
        maximumMarks: number | null;
        obtainedMarks: number | null;
        version: number | null;
    } {
        return {
            schoolId: null,
            examName: '',
            examDate: null,
            maximumMarks: null,
            obtainedMarks: null,
            version: null
        };
    }

    private validateSchoolPerformanceForm(): string {
        const form = this.schoolPerformanceForm;
        const maximumMarks = Number(form.maximumMarks);
        const obtainedValue: unknown = form.obtainedMarks;
        const marksPattern = /^\d{1,6}(\.\d{1,2})?$/;

        if (!form.schoolId) return 'School is required.';
        if (!form.examName.trim()) return 'Exam name is required.';
        if (form.examName.trim().length > 160) return 'Exam name must be 160 characters or fewer.';
        if (this.isSchoolPerformanceDateInvalid()) {
            return 'Future exam dates are not allowed. Please select today or an earlier date.';
        }
        if (!Number.isFinite(maximumMarks) || maximumMarks <= 0) return 'Maximum marks must be greater than zero.';
        if (!marksPattern.test(String(form.maximumMarks))) return 'Maximum marks support up to 6 integer digits and 2 decimals.';
        if (
            obtainedValue === null ||
            obtainedValue === undefined ||
            (typeof obtainedValue === 'string' && obtainedValue.trim() === '')
        ) {
            return 'Obtained marks are required.';
        }
        const obtainedMarks = Number(obtainedValue);
        if (!Number.isFinite(obtainedMarks) || obtainedMarks < 0) return 'Obtained marks cannot be negative.';
        if (!marksPattern.test(String(obtainedValue))) return 'Obtained marks support up to 6 integer digits and 2 decimals.';
        if (obtainedMarks > maximumMarks) return 'Obtained marks cannot exceed maximum marks.';

        return '';
    }

    get schoolPerformanceMaxExamDate(): string {
        return this.localToday();
    }

    isSchoolPerformanceDateInvalid(): boolean {
        const examDate = this.schoolPerformanceForm.examDate;
        return !!examDate && examDate > this.schoolPerformanceMaxExamDate;
    }

    private localToday(): string {
        const today = new Date();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        return `${today.getFullYear()}-${month}-${day}`;
    }

    markStatusLabel(status: StudentMarkResult['markStatus']): string {
        return {
            SCORED: 'Scored', PENDING: 'Pending', ABSENT: 'Absent',
            EXEMPT: 'Exempt', NOT_APPLICABLE: 'Not applicable'
        }[status];
    }

    goBack(): void {
        this.router.navigate(['/admin/students']);
    }

    editStudent(): void {
        if (!this.studentId) {
            return;
        }

        this.editPopupOpen = true;
        this.cdr.detectChanges();
    }

    openDownloadPopup(): void {
        if (!this.student) {
            return;
        }

        this.downloadPopupOpen = true;

        this.cdr.detectChanges();
    }

    private loadDownloadSelection(): void {
        const savedSelection =
            localStorage.getItem(this.downloadSelectionStorageKey);

        if (!savedSelection) {
            return;
        }

        try {
            const parsed = JSON.parse(savedSelection);

            this.downloadOptions = {
                personal: Boolean(parsed.personal),
                academic: Boolean(parsed.academic),
                attendance: Boolean(parsed.attendance),
                fees: Boolean(parsed.fees)
            };

            this.rememberDownloadSelection = true;
        } catch {
            localStorage.removeItem(
                this.downloadSelectionStorageKey
            );
        }
    }

    closeDownloadPopup(): void {
        this.downloadPopupOpen = false;
        this.cdr.detectChanges();
    }

    downloadStudentReport(): void {
        if (!this.student) {
            return;
        }

        if (this.rememberDownloadSelection) {
            localStorage.setItem(
                this.downloadSelectionStorageKey,
                JSON.stringify(this.downloadOptions)
            );
        } else {
            localStorage.removeItem(
                this.downloadSelectionStorageKey
            );
        }

        const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4'
        });

        const student = this.student;
        const institutionName =
            this.institutionName?.trim() || 'Institution';

        const reportDate = new Date().toLocaleDateString('en-IN');

        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();

        const margin = 14;
        const contentWidth = pageWidth - margin * 2;

        let currentY = 14;

        /*
         * -------------------------------------------------------
         * PAGE BACKGROUND
         * -------------------------------------------------------
         */

        const drawPageBackground = (): void => {
            doc.setFillColor(247, 248, 250);
            doc.rect(0, 0, pageWidth, pageHeight, 'F');
        };

        drawPageBackground();

        /*
         * -------------------------------------------------------
         * HEADER
         * -------------------------------------------------------
         */

        doc.setFillColor(255, 255, 255);
        doc.roundedRect(
            margin,
            currentY,
            contentWidth,
            30,
            3,
            3,
            'F'
        );

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(30, 41, 59);

        doc.text(
            institutionName,
            margin + 7,
            currentY + 9
        );

        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);

        doc.text(
            'Student Report',
            margin + 7,
            currentY + 16
        );

        doc.setFontSize(8);

        doc.text(
            `Generated ${reportDate}`,
            pageWidth - margin - 7,
            currentY + 10,
            { align: 'right' }
        );

        doc.setTextColor(30, 41, 59);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');

        doc.text(
            student.isActive ? 'ACTIVE' : 'INACTIVE',
            pageWidth - margin - 7,
            currentY + 18,
            { align: 'right' }
        );

        currentY += 36;

        /*
         * -------------------------------------------------------
         * STUDENT SUMMARY
         * -------------------------------------------------------
         */

        doc.setFillColor(255, 255, 255);

        doc.roundedRect(
            margin,
            currentY,
            contentWidth,
            25,
            3,
            3,
            'F'
        );

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);

        doc.text(
            student.name,
            margin + 7,
            currentY + 9
        );

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);

        doc.text(
            `Roll No: ${student.rollNumber || '—'}`,
            margin + 7,
            currentY + 16
        );

        doc.text(
            `Enrollment: ${student.enrollmentNumber || '—'}`,
            margin + 75,
            currentY + 16
        );

        currentY += 31;

        /*
         * -------------------------------------------------------
         * BASIC INFORMATION
         * -------------------------------------------------------
         */

        currentY = this.addReportSectionTitle(
            doc,
            'Basic Information',
            currentY
        );

        currentY = this.addCompactTable(
            doc,
            [
                ['Roll Number', student.rollNumber || '—'],
                ['Status', student.isActive ? 'Active' : 'Inactive']
            ],
            currentY,
            contentWidth,
            margin
        );

        /*
         * -------------------------------------------------------
         * PERSONAL
         * -------------------------------------------------------
         */

        if (this.downloadOptions.personal) {
            currentY = this.ensureReportSpace(
                doc,
                currentY,
                32,
                drawPageBackground
            );

            currentY = this.addReportSectionTitle(
                doc,
                'Personal Information',
                currentY
            );

            currentY = this.addCompactTable(
                doc,
                [
                    ['Email', student.email || '—'],
                    ['Phone', student.phone || '—'],
                    ['Alternative Phone', student.alternatePhone || '—']
                ],
                currentY,
                contentWidth,
                margin
            );
        }

        /*
         * -------------------------------------------------------
         * ACADEMIC
         * -------------------------------------------------------
         */

        if (this.downloadOptions.academic) {
            currentY = this.ensureReportSpace(
                doc,
                currentY,
                55,
                drawPageBackground
            );

            currentY = this.addReportSectionTitle(
                doc,
                'Academic Information',
                currentY
            );

            currentY = this.addCompactTable(
                doc,
                [
                    ['School', student.schoolName || 'No School'],
                    ['Academic Year', student.academicYearName || '—'],
                    ['Class', student.className || '—'],
                    ['Section', student.sectionName || '—'],
                    ['Enrollment Number', student.enrollmentNumber || '—']
                ],
                currentY,
                contentWidth,
                margin
            );
        }

        /*
         * -------------------------------------------------------
         * ATTENDANCE
         * -------------------------------------------------------
         */

        if (this.downloadOptions.attendance) {
            currentY = this.ensureReportSpace(
                doc,
                currentY,
                55,
                drawPageBackground
            );

            currentY = this.addReportSectionTitle(
                doc,
                'Attendance',
                currentY
            );

            const present = this.attendancePresentCount;
            const absent = this.attendanceAbsentCount;
            const total = this.attendanceTotalCount;
            const percentage = this.attendancePercentage;

            currentY = this.addCompactTable(
                doc,
                [
                    ['Total Records', String(total)],
                    ['Present', String(present)],
                    ['Absent', String(absent)],
                    ['Attendance Rate', `${percentage}%`]
                ],
                currentY,
                contentWidth,
                margin
            );

            if (this.attendance.length > 0) {
                currentY = this.ensureReportSpace(
                    doc,
                    currentY,
                    35,
                    drawPageBackground
                );

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8.5);
                doc.setTextColor(51, 65, 85);

                doc.text(
                    'Attendance Records',
                    margin,
                    currentY
                );

                currentY += 3;

                const attendanceRows = [...this.attendance]
                    .sort((a, b) =>
                        new Date(b.attendanceDate).getTime() -
                        new Date(a.attendanceDate).getTime()
                    )
                    .map(record => [
                        this.formatReportDate(record.attendanceDate),
                        record.status,
                        record.markedByTeacherName || '—'
                    ]);

                autoTable(doc, {
                    startY: currentY,
                    margin: {
                        left: margin,
                        right: margin
                    },
                    theme: 'grid',
                    head: [
                        ['Date', 'Status', 'Marked By']
                    ],
                    body: attendanceRows,
                    styles: {
                        font: 'helvetica',
                        fontSize: 7.5,
                        cellPadding: 2.5,
                        textColor: [51, 65, 85],
                        lineColor: [226, 232, 240],
                        lineWidth: 0.2
                    },
                    headStyles: {
                        fillColor: [241, 245, 249],
                        textColor: [51, 65, 85],
                        fontStyle: 'bold',
                        fontSize: 7.5
                    },
                    alternateRowStyles: {
                        fillColor: [250, 251, 252]
                    }
                });

                currentY = (doc as any).lastAutoTable.finalY + 7;
            }
        }

        /*
         * -------------------------------------------------------
         * FEES
         * -------------------------------------------------------
         */

        if (this.downloadOptions.fees) {
            currentY = this.ensureReportSpace(
                doc,
                currentY,
                55,
                drawPageBackground
            );

            currentY = this.addReportSectionTitle(
                doc,
                'Fee Information',
                currentY
            );

            if (this.studentFee) {
                currentY = this.addCompactTable(
                    doc,
                    [
                        [
                            'Original Amount',
                            this.formatCurrency(this.studentFee.originalAmount)
                        ],
                        [
                            'Discount',
                            this.formatCurrency(this.studentFee.discountAmount)
                        ],
                        [
                            'Payable Amount',
                            this.formatCurrency(this.studentFee.payableAmount)
                        ],
                        [
                            'Paid Amount',
                            this.formatCurrency(this.studentFee.paidAmount)
                        ],
                        [
                            'Remaining Amount',
                            this.formatCurrency(this.studentFee.remainingAmount)
                        ],
                        [
                            'Status',
                            this.studentFee.status
                        ]
                    ],
                    currentY,
                    contentWidth,
                    margin
                );

                if (this.feePayments.length > 0) {
                    currentY = this.ensureReportSpace(
                        doc,
                        currentY,
                        35,
                        drawPageBackground
                    );

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(8.5);
                    doc.setTextColor(51, 65, 85);

                    doc.text(
                        'Payment History',
                        margin,
                        currentY
                    );

                    currentY += 3;

                    autoTable(doc, {
                        startY: currentY,
                        margin: {
                            left: margin,
                            right: margin
                        },
                        theme: 'grid',
                        head: [
                            [
                                'Date',
                                'Amount',
                                'Method',
                                'Type',
                                'Status'
                            ]
                        ],
                        body: this.feePayments.map(payment => [
                            this.formatReportDate(payment.paymentDate),
                            this.formatCurrency(payment.amount),
                            payment.paymentMethod || '—',
                            payment.paymentType || '—',
                            payment.status || '—'
                        ]),
                        styles: {
                            font: 'helvetica',
                            fontSize: 7.5,
                            cellPadding: 2.5,
                            textColor: [51, 65, 85],
                            lineColor: [226, 232, 240],
                            lineWidth: 0.2
                        },
                        headStyles: {
                            fillColor: [241, 245, 249],
                            textColor: [51, 65, 85],
                            fontStyle: 'bold',
                            fontSize: 7.5
                        },
                        alternateRowStyles: {
                            fillColor: [250, 251, 252]
                        }
                    });
                }
            } else {
                currentY = this.addCompactTable(
                    doc,
                    [
                        [
                            'Fee Information',
                            'No fee information available'
                        ]
                    ],
                    currentY,
                    contentWidth,
                    margin
                );
            }
        }

        /*
         * -------------------------------------------------------
         * FOOTER
         * -------------------------------------------------------
         */

        const pageCount = doc.getNumberOfPages();

        for (let page = 1; page <= pageCount; page++) {
            doc.setPage(page);

            doc.setFillColor(247, 248, 250);
            doc.rect(0, pageHeight - 12, pageWidth, 12, 'F');

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7);
            doc.setTextColor(148, 163, 184);

            doc.text(
                `${institutionName} • Student Report`,
                margin,
                pageHeight - 5
            );

            doc.text(
                `Page ${page} of ${pageCount}`,
                pageWidth - margin,
                pageHeight - 5,
                { align: 'right' }
            );
        }

        const studentName = student.name
            .trim()
            .replace(/\s+/g, '-')
            .toLowerCase();

        doc.save(`student-report-${studentName}.pdf`);

        this.closeDownloadPopup();
    }

    private addReportSectionTitle(
        doc: jsPDF,
        title: string,
        y: number
    ): number {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(30, 41, 59);

        doc.text(title, 14, y);

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);

        doc.line(14, y + 2, 196, y + 2);

        return y + 7;
    }

    private addCompactTable(
        doc: jsPDF,
        rows: string[][],
        y: number,
        contentWidth: number,
        margin: number
    ): number {
        autoTable(doc, {
            startY: y,
            margin: {
                left: margin,
                right: margin
            },
            tableWidth: contentWidth,
            theme: 'grid',
            body: rows,
            styles: {
                font: 'helvetica',
                fontSize: 8,
                cellPadding: 2.8,
                textColor: [51, 65, 85],
                lineColor: [226, 232, 240],
                lineWidth: 0.2
            },
            columnStyles: {
                0: {
                    fontStyle: 'bold',
                    cellWidth: 55,
                    fillColor: [248, 250, 252]
                },
                1: {
                    cellWidth: 'auto'
                }
            }
        });

        return (doc as any).lastAutoTable.finalY + 7;
    }

    private ensureReportSpace(
        doc: jsPDF,
        currentY: number,
        requiredHeight: number,
        drawPageBackground: () => void
    ): number {
        const pageHeight = doc.internal.pageSize.getHeight();

        if (currentY + requiredHeight > pageHeight - 18) {
            doc.addPage();

            drawPageBackground();

            return 16;
        }

        return currentY;
    }

    private formatReportDate(value: string | null | undefined): string {
        if (!value) {
            return '—';
        }

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return value;
        }

        return date.toLocaleDateString('en-IN');
    }


    closeEditPopup(): void {
        this.editPopupOpen = false;
        this.cdr.detectChanges();
    }

    onStudentSaved(): void {
        this.closeEditPopup();

        if (this.studentId) {
            this.loadStudent(this.studentId);
        }
    }

    get studentName(): string {
        if (!this.student) {
            return 'Student';
        }

        return this.student.name?.trim() || 'Student';
    }

    get studentInitials(): string {
        if (!this.student) {
            return 'ST';
        }

        const parts = this.student.name?.trim().split(/\s+/).filter(Boolean) ?? [];
        const first = parts[0]?.charAt(0) ?? '';
        const last = parts.length > 1 ? parts.at(-1)?.charAt(0) ?? '' : '';

        return `${first}${last}`.toUpperCase() || 'ST';
    }

    private loadFees(): void {
        if (!this.student) return;

        this.feesLoading = true;
        this.feesError = '';
        this.studentFee = null;
        this.feePayments = [];
        this.feePaymentsLoading = false;
        this.feePaymentsError = '';
        this.feePaymentPage = 1;

        this.studentFeeService
            .getByClass(
                this.student.academicYearId,
                this.student.classId
            )
            .subscribe({
                next: response => {
                    const fees = response.data ?? [];

                    this.studentFee =
                        fees.find(
                            fee => fee.studentId === this.student?.id
                        ) ?? null;

                    this.feesLoading = false;

                    if (this.studentFee) {
                        this.loadFeePayments(this.studentFee.id);
                    }

                    this.cdr.detectChanges();
                },

                error: error => {
                    console.error(
                        'Failed to load student fees:'
                    );

                    this.feesLoading = false;
                    this.feesError =
                        error?.error?.message ||
                        'Fee information is unavailable.';

                    this.cdr.detectChanges();
                }
            });
    }

    private loadFeePayments(studentFeeId: number): void {
        this.feePaymentsLoading = true;
        this.feePaymentsError = '';
        this.studentFeeService
            .getPayments(studentFeeId)
            .subscribe({
                next: payments => {
                    this.feePayments = [...(payments ?? [])].sort((left, right) =>
                        (right.paymentDate ?? '').localeCompare(left.paymentDate ?? '') || right.id - left.id);
                    this.feePaymentPage = 1;
                    this.feePaymentsLoading = false;
                    this.feePaymentsError = '';
                    this.cdr.detectChanges();
                },

                error: error => {
                    console.error(
                        'Failed to load fee payments:'
                    );

                    this.feePayments = [];
                    this.feePaymentsLoading = false;
                    this.feePaymentsError =
                        error?.error?.message ||
                        'Payment history is unavailable.';
                    this.cdr.detectChanges();
                }
            });
    }

    formatCurrency(value: number | null | undefined): string {
        const amount = value ?? 0;

        return `Rs. ${amount.toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })}`;
    }

    displayStudentValue(value: string | null | undefined): string {
        return this.hasStudentText(value) ? value : 'Not provided';
    }

    isCopyableEmail(value: string | null | undefined): boolean {
        const email = typeof value === 'string' ? value.trim() : '';
        return email.length > 0 && new FormControl(email, Validators.email).valid;
    }

    isCopyablePhone(value: string | null | undefined): boolean {
        const phone = typeof value === 'string' ? value.trim() : '';
        // The student form allows international phone text and only limits its length.
        return phone.length > 0 && phone.length <= 20;
    }

    isCopyableAcademicIdentifier(value: string | null | undefined): boolean {
        return this.hasStudentText(value);
    }

    async copyPersonalField(
        label: 'Email address' | 'Primary phone' | 'Alternative phone',
        value: string | null | undefined
    ): Promise<void> {
        const canCopy = label === 'Email address'
            ? this.isCopyableEmail(value)
            : this.isCopyablePhone(value);
        const text = typeof value === 'string' ? value.trim() : '';

        if (!canCopy || !text) {
            return;
        }

        await this.copyWorkspaceText(label, text);
    }

    async copyAcademicIdentifier(
        label: 'Roll number' | 'Enrollment number',
        value: string | null | undefined
    ): Promise<void> {
        if (!this.hasStudentText(value) || typeof value !== 'string') {
            return;
        }

        await this.copyWorkspaceText(label, value);
    }

    private hasStudentText(value: string | null | undefined): value is string {
        return typeof value === 'string' && value.trim().length > 0;
    }

    private async copyWorkspaceText(label: string, value: string): Promise<void> {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
            this.feedbackService.show({
                kind: 'error',
                message: `Copying the ${label.toLowerCase()} is unavailable in this browser. Select it manually.`
            });
            return;
        }

        try {
            await navigator.clipboard.writeText(value);
            this.feedbackService.show({
                kind: 'success',
                message: `${label} copied to clipboard.`
            });
        } catch {
            this.feedbackService.show({
                kind: 'error',
                message: `Unable to copy the ${label.toLowerCase()}. Select it manually.`
            });
        }
    }

    addPayment(): void {
        if (!this.studentFee) {
            return;
        }

        this.router.navigate([
            '/admin/fees/student-fees',
            this.studentFee.id,
            'payment'
        ]);
    }

    viewReceipts(): void {
        if (!this.studentFee) {
            return;
        }

        this.router.navigate([
            '/admin/fees/student-fees',
            this.studentFee.id,
            'receipts'
        ]);
    }

    viewFee(): void {
        if (!this.studentFee) {
            return;
        }

        this.router.navigate([
            '/admin/fees/student-fees',
            this.studentFee.id
        ]);
    }

    openAddPaymentPopup(): void {
        if (!this.canAddPayment) {
            return;
        }

        this.addPaymentPopupOpen = true;
        this.cdr.detectChanges();
    }

    openPaymentEdit(payment: FeePayment): void {
    if (payment.status !== 'VERIFIED') {
        return;
    }

    

    this.editingPayment = payment;

    this.editPaymentType = payment.paymentType;
    this.editPaymentAmount = payment.amount;
    this.editPaymentAmountInput = formatMoneyInput(payment.amount);
    this.editPaymentAmountError = '';
    this.editDiscountType = payment.discountType;
    this.editDiscountValue = payment.discountValue;
    this.editDiscountValueInput = formatMoneyInput(payment.discountValue);
    this.editDiscountValueError = '';
    this.editPaymentMethod = payment.paymentMethod;
    this.editPaymentDate = payment.paymentDate;
    this.editPaymentNotes = payment.notes ?? '';
    this.editRevisionReason = '';

    this.paymentEditErrorMessage = '';
    this.paymentEditPopupOpen = true;

    this.cdr.detectChanges();
}



openPaymentReceipt(payment: FeePayment): void {
    if (!this.studentFee) {
        return;
    }

    this.receiptLoading = true;
    this.receiptErrorMessage = '';
    this.selectedReceipt = null;
    this.receiptPopupOpen = true;

    this.receiptService
        .getByStudentFee(this.studentFee.id)
        .subscribe({
            next: receipts => {
                const receipt = receipts.find(
                    item => item.paymentId === payment.id
                );

                if (!receipt) {
                    this.receiptErrorMessage =
                        'Receipt not found for this payment.';
                } else {
                    this.selectedReceipt = receipt;
                }

                this.receiptLoading = false;
                this.cdr.detectChanges();
            },

            error: error => {
                this.receiptLoading = false;
                this.receiptErrorMessage =
                    error?.error?.message ||
                    'Failed to load receipt.';

                this.cdr.detectChanges();
            }
        });
}



closeReceiptPopup(): void {
  this.receiptPopupOpen = false;
  this.selectedReceipt = null;
  this.receiptLoading = false;
  this.receiptErrorMessage = '';

  this.cdr.detectChanges();
}

closePaymentEdit(): void {
  if (this.paymentSaving) return;

  this.paymentEditPopupOpen = false;
  this.editingPayment = null;
  this.paymentEditErrorMessage = '';

  this.cdr.detectChanges();
}

onEditPaymentAmountChange(): void {
  const parsed = parseMoneyInput(this.editPaymentAmountInput, 'Payment amount');
  this.editPaymentAmount = parsed.value;
  this.editPaymentAmountError = parsed.error ||
    (parsed.value !== null && parsed.value <= 0
      ? 'Payment amount must be greater than 0.'
      : '');
  this.onEditDiscountValueChange();
  this.cdr.detectChanges();
}

onEditDiscountTypeChange(): void {
  if (this.editDiscountType === 'NONE') {
    this.editDiscountValue = 0;
    this.editDiscountValueInput = '0.00';
    this.editDiscountValueError = '';
  } else {
    this.editDiscountValueInput = formatMoneyInput(this.editDiscountValue ?? 0);
    this.onEditDiscountValueChange();
  }
  this.cdr.detectChanges();
}

onEditDiscountValueChange(): void {
  const parsed = parseDecimalInput(this.editDiscountValueInput, 'Discount value');
  this.editDiscountValue = parsed.value;
  this.editDiscountValueError = parsed.error;

  if (!this.editDiscountValueError && parsed.value !== null) {
    if (parsed.value < 0) this.editDiscountValueError = 'Discount value cannot be negative.';
    if (this.editDiscountType === 'PERCENTAGE' && parsed.value > 100) {
      this.editDiscountValueError = 'Percentage discount cannot exceed 100%.';
    }
    if (this.editDiscountType === 'FIXED_AMOUNT' && this.editPaymentAmount !== null &&
        parsed.value > this.editPaymentAmount) {
      this.editDiscountValueError = 'Fixed discount cannot exceed the payment amount.';
    }
  }
  this.cdr.detectChanges();
}

savePaymentEdit(): void {
  if (!this.editingPayment || this.paymentSaving) return;

  this.paymentEditErrorMessage = '';

  const parsedAmount = parseMoneyInput(this.editPaymentAmountInput, 'Payment amount');
  this.editPaymentAmount = parsedAmount.value;
  this.editPaymentAmountError = parsedAmount.error ||
    (parsedAmount.value !== null && parsedAmount.value <= 0
      ? 'Payment amount must be greater than 0.'
      : '');
  if (this.editPaymentAmountError || parsedAmount.value === null) {
    this.paymentEditErrorMessage = this.editPaymentAmountError || 'Payment amount is required.';
    this.cdr.detectChanges();
    return;
  }

  if (!this.editPaymentType) {
    this.paymentEditErrorMessage = 'Payment type is required.';
    this.cdr.detectChanges();
    return;
  }

  if (!this.editDiscountType) {
    this.paymentEditErrorMessage = 'Discount type is required.';
    this.cdr.detectChanges();
    return;
  }

  const parsedDiscount = this.editDiscountType === 'NONE'
    ? { value: 0, error: '' }
    : parseDecimalInput(this.editDiscountValueInput, 'Discount value');
  const discountValue = parsedDiscount.value;
  this.editDiscountValue = discountValue;
  this.editDiscountValueError = parsedDiscount.error ||
    (discountValue !== null && discountValue < 0
      ? 'Discount value cannot be negative.'
      : '');

  if (this.editDiscountValueError || discountValue === null) {
    this.paymentEditErrorMessage = this.editDiscountValueError || 'Discount value is required.';
    this.cdr.detectChanges();
    return;
  }

  if (this.editDiscountType === 'NONE' && discountValue !== 0) {
    this.paymentEditErrorMessage =
      'Discount value must be 0 when discount type is NONE.';
    this.cdr.detectChanges();
    return;
  }

  if (
    this.editDiscountType === 'PERCENTAGE' &&
    discountValue > 100
  ) {
    this.paymentEditErrorMessage =
      'Percentage discount cannot exceed 100%.';
    this.cdr.detectChanges();
    return;
  }

  if (this.editDiscountType === 'FIXED_AMOUNT' && discountValue > parsedAmount.value) {
    this.editDiscountValueError = 'Fixed discount cannot exceed the payment amount.';
    this.paymentEditErrorMessage = this.editDiscountValueError;
    this.cdr.detectChanges();
    return;
  }

  if (!this.editPaymentMethod) {
    this.paymentEditErrorMessage = 'Payment method is required.';
    this.cdr.detectChanges();
    return;
  }

  if (!this.editPaymentDate) {
    this.paymentEditErrorMessage = 'Payment date is required.';
    this.cdr.detectChanges();
    return;
  }

  if (!this.editRevisionReason.trim()) {
    this.paymentEditErrorMessage = 'Revision reason is required.';
    this.cdr.detectChanges();
    return;
  }

  this.paymentSaving = true;

  const paymentId = this.editingPayment.id;

  const request = {
    amount: parsedAmount.value,
    paymentDate: this.editPaymentDate,
    paymentMethod: this.editPaymentMethod,
    paymentType: this.editPaymentType,
    discountType: this.editDiscountType,
    discountValue,
    notes: this.editPaymentNotes.trim() || null,
    revisionReason: this.editRevisionReason.trim()
  };

  this.studentFeeService
    .updatePayment(paymentId, request)
    .subscribe({
      next: () => {
        this.paymentSaving = false;
        this.paymentEditPopupOpen = false;
        this.editingPayment = null;

        // Refresh the workspace fee summary + payment history
        this.loadFees();
        this.feedbackService.show({ kind: 'success', message: 'Payment updated successfully.' });

        this.cdr.detectChanges();
      },
      error: error => {
        this.paymentSaving = false;

        this.paymentEditErrorMessage =
          error?.error?.message ||
          error?.message ||
          'Failed to update payment.';

        this.cdr.detectChanges();
      }
    });
}

    closeAddPaymentPopup(): void {
        this.addPaymentPopupOpen = false;
        this.cdr.detectChanges();
    }

    onPaymentSaved(): void {
        this.addPaymentPopupOpen = false;

        if (this.student?.id !== undefined) {
            this.loadFees();
        }

        this.cdr.detectChanges();
    }

    downloadSelectedReceipt(): void {
  if (!this.selectedReceipt) {
    return;
  }

  this.receiptService
    .downloadPdf(this.selectedReceipt.id)
    .subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download =
          `receipt-${this.selectedReceipt!.receiptNumber}.pdf`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        window.URL.revokeObjectURL(url);
        this.feedbackService.show({ kind: 'success', message: 'Receipt downloaded successfully.' });
      },
      error: (error) => {
        console.error('Receipt PDF download error:');

        this.receiptErrorMessage =
          error?.error?.message ||
          error?.message ||
          'Failed to download receipt PDF.';

        this.cdr.detectChanges();
      }
    });
}
}
