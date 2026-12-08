import { withAdminLayout } from '../../components/admin/withAdminLayout';
import { ReviewsManagementPage } from '../../components/admin/ReviewsManagementPage';

export const getServerSideProps = async () => ({ props: {} });

function ReviewsAdminContent() {
  return <ReviewsManagementPage />;
}

export default withAdminLayout(ReviewsAdminContent, {
  permission: 'manage:reviews',
  featureName: 'Reviews Management',
});
