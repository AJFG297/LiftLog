import { useIncomingPlanFile } from '@/hooks/useIncomingPlanFile';
import { useAppSelector } from '@/store';
import { selectPendingImport } from '@/store/program';
import { usePathname, useRouter } from 'expo-router';
import { useEffect } from 'react';

/**
 * Routes a parsed plan or routine to the preview screen for confirmation.
 * A spreadsheet sent to the AI to convert instead routes to the AI planner.
 */
export function PlanImportGate() {
  useIncomingPlanFile();
  const pendingImport = useAppSelector(selectPendingImport);
  const isReceivingShare = usePathname() === '/share';
  const hasPendingSpreadsheet = useAppSelector((s) => !!s.aiPlanner.pendingSpreadsheet);
  const { navigate } = useRouter();
  useEffect(() => {
    // The deep-link handler leaves its root-stack route before we open the preview in the tab stack.
    if (pendingImport && !isReceivingShare) {
      navigate('/routines/import-plan');
    }
  }, [pendingImport, isReceivingShare, navigate]);
  useEffect(() => {
    if (hasPendingSpreadsheet) {
      navigate('/routines/ai/planner');
    }
  }, [hasPendingSpreadsheet, navigate]);
  return null;
}
