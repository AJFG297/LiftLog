import { useEffect, useRef } from 'react';
import { useTranslate } from '@tolgee/react';
import { useToast } from '@/components/presentation/foundation/toast';
import { useServices } from '@/components/smart/services-provider';
import type { Session } from '@/models/session-models';

/** The history read can outlive a tap or its screen. Only the most recent request may start a workout. */
export function useRepeatWorkout() {
  const { sessionService, logger } = useServices();
  const toast = useToast();
  const { t } = useTranslate();
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  return (past: Session, start: (next: Session) => void) => {
    const current = ++request.current;
    void sessionService.repeatSession(past).then(
      (next) => {
        if (request.current === current) start(next);
      },
      (error) => {
        logger.error('Failed to read the previous workout for Do again', error);
        if (request.current === current) toast.show({ message: t('workout_detail.repeat_failed.message') });
      },
    );
  };
}
