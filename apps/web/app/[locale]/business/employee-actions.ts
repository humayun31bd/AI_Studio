'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import * as emp from '@/lib/employees';
import { orBack } from '@/lib/action';
import { requireBiz } from './guard';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const input = (fd: FormData): emp.EmployeeInput => ({
  name: s(fd, 'name'), phone: s(fd, 'phone'), employeeCode: s(fd, 'employeeCode'), designation: s(fd, 'designation'), department: s(fd, 'department'),
  employmentType: s(fd, 'employmentType'), joinedOn: s(fd, 'joinedOn') ? new Date(s(fd, 'joinedOn') + 'T00:00:00Z') : null,
  monthlySalary: s(fd, 'monthlySalary') ? Number(s(fd, 'monthlySalary')) : null, nid: s(fd, 'nid'), address: s(fd, 'address'), emergencyContact: s(fd, 'emergencyContact'), hrNotes: s(fd, 'hrNotes'),
});
const refresh = () => revalidatePath('/[locale]/business', 'layout');

export async function createEmployee(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => emp.createEmployee(a, input(fd), { email: s(fd, 'email'), password: s(fd, 'password'), roleId: s(fd, 'roleId') }), { en: 'Employee added.', bn: 'কর্মী যোগ হয়েছে।' });
  refresh();
}

export async function updateEmployee(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => emp.updateEmployee(a, s(fd, 'id'), input(fd)), { en: 'Profile saved.', bn: 'প্রোফাইল সংরক্ষণ হয়েছে।' });
  refresh();
}

export async function toggleEmployee(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => emp.toggleEmployee(a, s(fd, 'id')), { en: 'Employee status updated.', bn: 'কর্মীর অবস্থা হালনাগাদ হয়েছে।' });
  refresh();
}

export async function deleteEmployee(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => emp.deleteEmployee(a, s(fd, 'id')), { en: 'Employee deleted.', bn: 'কর্মী মুছে ফেলা হয়েছে।' });
  refresh();
}

export async function runPayroll(fd: FormData) {
  const a = await requireBiz();
  let r = { created: 0, skipped: 0 };
  await orBack(async () => {
    r = await emp.runPayroll(a, s(fd, 'month'), { status: s(fd, 'status') === 'approved' ? 'approved' : 'paid', method: s(fd, 'method') });
  });
  refresh();
  redirect(`?tab=payroll&payroll=${r.created}-${r.skipped}`);
}
