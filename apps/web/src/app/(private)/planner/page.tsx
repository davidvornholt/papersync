import { Suspense } from 'react';
import { PlannerScreen } from '@/features/planner/screens/planner-screen';

const PlannerPage = (): React.ReactElement => (
  <Suspense fallback={<p role="status">Opening planner…</p>}>
    <PlannerScreen />
  </Suspense>
);

export default PlannerPage;
