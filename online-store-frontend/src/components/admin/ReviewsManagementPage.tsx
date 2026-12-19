import { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageSquareQuote, Pencil, Plus, RotateCcw, Search, Star, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { reviewAdminAPI, type AdminReviewKind, type AdminReviewRecord, type AdminReviewStatus } from '../../lib/api';
import { formatDate } from '../../lib/utils';
import { useLanguage } from '../../lib/i18n';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Pagination } from './Pagination';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

const PAGE_SIZE = 10;

type ReviewForm = { name: string; rating: string; comment: string; avatar: string };

const emptyForm: ReviewForm = { name: '', rating: '5', comment: '', avatar: '' };

export function ReviewsManagementPage() {
  const { locale } = useLanguage();
  const isVietnamese = locale === 'vi';
  const text = useMemo(() => isVietnamese ? {
    title: 'Quản lý đánh giá', description: 'Quản lý review khách hàng và testimonial mẫu riêng biệt.',
    customerTab: 'Review khách', testimonialTab: 'Testimonial mẫu', active: 'Đang bật', inactive: 'Đang tắt', deleted: 'Đã xóa',
    search: 'Tìm theo tên hoặc nội dung', searchButton: 'Tìm kiếm', add: 'Thêm testimonial', loading: 'Đang tải...', empty: 'Không có nội dung trong mục này.',
    activeBadge: 'Đang hiển thị', inactiveBadge: 'Đang ẩn', deletedBadge: 'Đã xóa', user: 'Tài khoản', product: 'Sản phẩm', noProduct: 'Không gắn với sản phẩm',
    edit: 'Sửa', enable: 'Bật hiển thị', disable: 'Tắt hiển thị', remove: 'Xóa', restore: 'Khôi phục',
    formCreate: 'Thêm testimonial mẫu', formEdit: 'Chỉnh sửa nội dung', name: 'Tên hiển thị', rating: 'Điểm đánh giá', comment: 'Nội dung', avatar: 'URL ảnh đại diện (không bắt buộc)',
    cancel: 'Hủy', save: 'Lưu', saving: 'Đang lưu...', nameRequired: 'Vui lòng nhập tên hiển thị.', commentRequired: 'Vui lòng nhập nội dung.', ratingRequired: 'Điểm đánh giá phải từ 1 đến 5.',
    deleteConfirm: 'Bạn có chắc muốn xóa nội dung này?', loadError: 'Không thể tải danh sách đánh giá.', saveSuccess: 'Đã lưu thay đổi.', createSuccess: 'Đã thêm testimonial.',
    statusSuccess: 'Đã cập nhật trạng thái hiển thị.', deleteSuccess: 'Đã chuyển nội dung vào mục đã xóa.', restoreSuccess: 'Đã khôi phục nội dung.', customerNote: 'Review khách chỉ do khách đã đăng nhập tạo. Admin có thể kiểm duyệt, chỉnh sửa, bật/tắt hoặc xóa.',
  } : {
    title: 'Reviews management', description: 'Manage customer reviews and sample testimonials separately.',
    customerTab: 'Customer reviews', testimonialTab: 'Sample testimonials', active: 'Active', inactive: 'Hidden', deleted: 'Deleted',
    search: 'Search by name or content', searchButton: 'Search', add: 'Add testimonial', loading: 'Loading...', empty: 'No content in this section.',
    activeBadge: 'Visible', inactiveBadge: 'Hidden', deletedBadge: 'Deleted', user: 'Account', product: 'Product', noProduct: 'Not linked to a product',
    edit: 'Edit', enable: 'Show', disable: 'Hide', remove: 'Delete', restore: 'Restore',
    formCreate: 'Add sample testimonial', formEdit: 'Edit content', name: 'Display name', rating: 'Rating', comment: 'Content', avatar: 'Avatar URL (optional)',
    cancel: 'Cancel', save: 'Save', saving: 'Saving...', nameRequired: 'Enter a display name.', commentRequired: 'Enter the content.', ratingRequired: 'Rating must be from 1 to 5.',
    deleteConfirm: 'Are you sure you want to delete this content?', loadError: 'Could not load reviews.', saveSuccess: 'Changes saved.', createSuccess: 'Testimonial added.',
    statusSuccess: 'Visibility updated.', deleteSuccess: 'Moved to deleted items.', restoreSuccess: 'Content restored.', customerNote: 'Customer reviews can only be created by signed-in customers. Admins can moderate, edit, show/hide, or delete them.',
  }, [isVietnamese]);

  const [kind, setKind] = useState<AdminReviewKind>('customer_review');
  const [status, setStatus] = useState<AdminReviewStatus>('active');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [reviews, setReviews] = useState<AdminReviewRecord[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingReview, setEditingReview] = useState<AdminReviewRecord | null>(null);
  const [form, setForm] = useState<ReviewForm>(emptyForm);

  const loadReviews = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await reviewAdminAPI.getReviews(kind, status, page, PAGE_SIZE, keyword);
      setReviews(response.reviews || []);
      setTotalPages(response.pages || 1);
    } catch {
      setReviews([]);
      setTotalPages(1);
      toast.error(text.loadError);
    } finally {
      setIsLoading(false);
    }
  }, [kind, status, page, keyword, text.loadError]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const openCreate = () => {
    setEditingReview(null);
    setForm(emptyForm);
    setIsFormOpen(true);
  };

  const openEdit = (review: AdminReviewRecord) => {
    setEditingReview(review);
    setForm({
      name: review.name || '',
      rating: String(review.rating || 5),
      comment: review.comment || '',
      avatar: review.avatar || '',
    });
    setIsFormOpen(true);
  };

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rating = Number(form.rating);
    if (!editingReview && !form.name.trim()) return toast.error(text.nameRequired);
    if (!form.comment.trim()) return toast.error(text.commentRequired);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) return toast.error(text.ratingRequired);

    try {
      setIsSubmitting(true);
      if (editingReview) {
        await reviewAdminAPI.updateReview(editingReview._id, {
          ...(kind === 'testimonial' ? { name: form.name.trim(), avatar: form.avatar.trim() || null } : {}),
          rating,
          comment: form.comment.trim(),
        });
        toast.success(text.saveSuccess);
      } else {
        await reviewAdminAPI.createTestimonial({
          name: form.name.trim(),
          rating,
          comment: form.comment.trim(),
          avatar: form.avatar.trim() || null,
        });
        toast.success(text.createSuccess);
      }
      setIsFormOpen(false);
      await loadReviews();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : text.loadError);
    } finally {
      setIsSubmitting(false);
    }
  };

  const changeStatus = async (review: AdminReviewRecord) => {
    try {
      await reviewAdminAPI.setActive(review._id, !review.isActive);
      toast.success(text.statusSuccess);
      await loadReviews();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : text.loadError);
    }
  };

  const deleteReview = async (review: AdminReviewRecord) => {
    if (!window.confirm(text.deleteConfirm)) return;
    try {
      await reviewAdminAPI.deleteReview(review._id);
      toast.success(text.deleteSuccess);
      await loadReviews();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : text.loadError);
    }
  };

  const restoreReview = async (review: AdminReviewRecord) => {
    try {
      await reviewAdminAPI.restoreReview(review._id);
      toast.success(text.restoreSuccess);
      await loadReviews();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : text.loadError);
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{text.title}</h1>
          <p className="mt-1 text-sm text-slate-600">{text.description}</p>
        </div>
        {kind === 'testimonial' && status !== 'deleted' && (
          <Button onClick={openCreate} className="bg-red-600 text-white hover:bg-red-700">
            <Plus className="mr-2 h-4 w-4" />{text.add}
          </Button>
        )}
      </header>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        {text.customerNote}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        <button type="button" onClick={() => { setKind('customer_review'); setPage(1); }} className={`border-b-2 px-4 py-3 text-sm font-semibold ${kind === 'customer_review' ? 'border-red-600 text-red-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
          {text.customerTab}
        </button>
        <button type="button" onClick={() => { setKind('testimonial'); setPage(1); }} className={`border-b-2 px-4 py-3 text-sm font-semibold ${kind === 'testimonial' ? 'border-red-600 text-red-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
          {text.testimonialTab}
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={searchInput} onChange={event => setSearchInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { setKeyword(searchInput.trim()); setPage(1); } }} placeholder={text.search} className="pl-9" />
        </div>
        <Button type="button" variant="outline" onClick={() => { setKeyword(searchInput.trim()); setPage(1); }}>{text.searchButton}</Button>
        <select aria-label="Status" value={status} onChange={event => { setStatus(event.target.value as AdminReviewStatus); setPage(1); }} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
          <option value="active">{text.active}</option>
          <option value="inactive">{text.inactive}</option>
          <option value="deleted">{text.deleted}</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">{text.loading}</div>
        ) : reviews.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">{text.empty}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {reviews.map(review => {
              const deleted = review.isDeleted || status === 'deleted';
              const productName = typeof review.product === 'object' ? review.product?.name : null;
              return (
                <article key={review._id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
                    {review.avatar ? <img src={review.avatar} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-slate-900">{review.name || review.user?.name || '—'}</h2>
                      <Badge variant="outline" className={deleted ? 'border-slate-300 text-slate-500' : review.isActive ? 'border-emerald-300 text-emerald-700' : 'border-amber-300 text-amber-700'}>
                        {deleted ? text.deletedBadge : review.isActive ? text.activeBadge : text.inactiveBadge}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-sm text-amber-600"><Star className="h-4 w-4 fill-current" />{review.rating}/5</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{review.comment}</p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      {review.user?.email && <span>{text.user}: {review.user.name || review.user.email}</span>}
                      {productName && <span>{text.product}: {productName}</span>}
                      {kind === 'testimonial' && !productName && <span>{text.noProduct}</span>}
                      {review.createdAt && <span>{formatDate(review.createdAt)}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                    {deleted ? (
                      <Button size="sm" variant="outline" onClick={() => void restoreReview(review)}><RotateCcw className="mr-1 h-4 w-4" />{text.restore}</Button>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(review)}><Pencil className="mr-1 h-4 w-4" />{text.edit}</Button>
                        <Button size="sm" variant="outline" onClick={() => void changeStatus(review)}>{review.isActive ? text.disable : text.enable}</Button>
                        <Button size="sm" variant="destructive" onClick={() => void deleteReview(review)}><Trash2 className="mr-1 h-4 w-4" />{text.remove}</Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!isLoading && <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />}
      </div>

      <Dialog open={isFormOpen} onOpenChange={open => { if (!isSubmitting) setIsFormOpen(open); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingReview ? text.formEdit : text.formCreate}</DialogTitle>
            <DialogDescription>{kind === 'customer_review' ? text.customerNote : text.testimonialTab}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitForm} className="space-y-4">
            {(kind === 'testimonial' || !editingReview) && (
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                {text.name}
                <Input value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} required />
              </label>
            )}
            {kind === 'testimonial' && (
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                {text.avatar}
                <Input type="url" value={form.avatar} onChange={event => setForm(current => ({ ...current, avatar: event.target.value }))} />
              </label>
            )}
            <label className="block space-y-1 text-sm font-medium text-slate-700">
              {text.rating}
              <select value={form.rating} onChange={event => setForm(current => ({ ...current, rating: event.target.value }))} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                {[5, 4, 3, 2, 1].map(rating => <option key={rating} value={rating}>{rating}/5</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium text-slate-700">
              {text.comment}
              <Textarea value={form.comment} onChange={event => setForm(current => ({ ...current, comment: event.target.value }))} required rows={5} />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsFormOpen(false)} disabled={isSubmitting}>{text.cancel}</Button>
              <Button type="submit" disabled={isSubmitting} className="bg-red-600 text-white hover:bg-red-700">
                <MessageSquareQuote className="mr-2 h-4 w-4" />{isSubmitting ? text.saving : text.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
