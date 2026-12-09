import CardActions from '@/components/presentation/foundation/card-actions';
import ConfirmationDialog from '@/components/presentation/foundation/confirmation-dialog';
import EmptyInfo from '@/components/presentation/foundation/empty-info';
import IconButton from '@/components/presentation/foundation/icon-button';
import { HistoryActivityCalendar } from '@/components/smart/history-activity-calendar';
import { HistoryPrBadges } from '@/components/smart/pr-badges';
import { WhoElseTrainedCard } from '@/components/smart/who-else-trained-card';
import { ReactionSummary } from '@/components/smart/reaction-summary';
import LimitedHtml from '@/components/presentation/foundation/limited-html';
import SessionSummary from '@/components/presentation/summary/session-summary';
import SessionSummaryTitle from '@/components/presentation/summary/session-summary-title';
import SplitCardControl from '@/components/presentation/foundation/split-card-control';
import { StreakCard } from '@/components/presentation/summary/streak-card';
import { spacing } from '@/hooks/useAppTheme';
import { useOwnActivity, usePersonalRecords, useStreakStats } from '@/hooks/useOwnActivity';
import { useScroll } from '@/hooks/useScrollListener';
import { useToday } from '@/hooks/useToday';
import { useWorkoutQuery } from '@/hooks/useWorkoutQuery';
import { Session } from '@/models/session-models';
import { useAppSelector } from '@/store';
import { addUnpublishedSessionId, encryptAndShare, removeReactionsForEvents } from '@/store/feed';
import { deleteStoredSession, putStoredSession, selectActiveSession } from '@/store/stored-sessions';
import { useRepeatWorkout } from '@/hooks/useRepeatWorkout';
import { LocalDate, YearMonth } from '@js-joda/core';
import { T, useTranslate } from '@tolgee/react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { LegendList } from '@legendapp/list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Tooltip } from 'react-native-paper';
import Button from '@/components/presentation/foundation/button';
import { useDispatch } from 'react-redux';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useStartWorkout } from '@/hooks/useStartWorkout';
import { SharedSession } from '@/models/feed-models';

export default function History() {
  const { t } = useTranslate();
  const dispatch = useDispatch();
  const formatDate = useFormatDate();
  // Home's calendar opens history on a day with several workouts, listing just that day's.
  // Read once: Home always pushes a new History, so the param never changes under a mounted screen.
  const { date } = useLocalSearchParams<{ date?: string }>();
  const [initialDate] = useState(() => parseDateParam(date));
  const [currentYearMonth, setCurrentYearMonth] = useState(() =>
    initialDate ? YearMonth.from(initialDate) : YearMonth.now(),
  );
  const { handleScroll } = useScroll();
  const insets = useSafeAreaInsets();
  const latesBodyweight = useAppSelector((x) =>
    x.program.upcomingSessions.map((x) => x.at(0)?.bodyweight).unwrapOr(undefined),
  );
  const [selectedDate, setSelectedDate] = useState<LocalDate | undefined>(initialDate);
  // Queried from the workout tables, and re-queried after a write once this screen is focused again, so
  // an edit on /history/edit shows here on the way back without costing anything while it happens.
  const sessionsInMonth = useWorkoutQuery(
    (repository) => repository.finishedBetween(currentYearMonth.atDay(1), currentYearMonth.atEndOfMonth()),
    [currentYearMonth.toString()],
  );
  const sessionsOnSelectedDate = useWorkoutQuery(
    (repository) => (selectedDate ? repository.finishedBetween(selectedDate, selectedDate) : Promise.resolve([])),
    [selectedDate?.toString()],
  );
  // Undefined while the query for what's shown is in flight, so the empty state can't flash first.
  const visibleSessions = selectedDate ? sessionsOnSelectedDate : sessionsInMonth;
  const personalRecords = usePersonalRecords();
  const today = useToday();
  const own = useOwnActivity();
  const streakStats = useStreakStats(own, today);
  const { push } = useRouter();
  const currentWorkoutSession = useAppSelector(selectActiveSession);
  const startWorkoutSession = useStartWorkout();
  const repeat = useRepeatWorkout();
  const onSelectSession = (session: Session) => {
    push(`/history/edit?sessionId=${encodeURIComponent(session.id)}`);
  };
  const createSessionAtDate = (date: LocalDate) => {
    const newSession = Session.freeformSession(date, latesBodyweight);
    dispatch(putStoredSession(newSession));
    onSelectSession(newSession);
  };
  const [replaceCurrentSessionConfirmOpen, setReplaceCurrentSessionConfirmOpen] = useState(false);
  const [deleteSelectedWorkoutConfirmOpen, setDeleteSelectedWorkoutConfirmOpen] = useState(false);
  const [selectedWorkout, setSelectedWorkout] = useState<Session>();
  const deleteWorkout = (session: Session, force = false) => {
    if (!force) {
      setSelectedWorkout(session);
      setDeleteSelectedWorkoutConfirmOpen(true);
    } else if (selectedWorkout) {
      dispatch(deleteStoredSession(selectedWorkout.id));
      dispatch(addUnpublishedSessionId(selectedWorkout.id));
      dispatch(removeReactionsForEvents([selectedWorkout.id]));
      setDeleteSelectedWorkoutConfirmOpen(false);
      setSelectedWorkout(undefined);
    }
  };

  const startWorkout = (session: Session, force = false) => {
    if (currentWorkoutSession && !force) {
      setSelectedWorkout(session);
      setReplaceCurrentSessionConfirmOpen(true);
    } else {
      repeat(session, (next) => {
        startWorkoutSession(next);
        setReplaceCurrentSessionConfirmOpen(false);
        setSelectedWorkout(undefined);

        push('/(tabs)/(session)/session', { withAnchor: true });
      });
    }
  };
  const handleSharePress = (session: Session) => {
    dispatch(
      encryptAndShare({
        item: new SharedSession(session),
        title: t('workout.shared_item.title'),
      }),
    );
  };
  return (
    <>
      <Stack.Screen
        options={{
          title: t('generic.history.title'),
        }}
      />
      <LegendList
        testID="history-list"
        maintainVisibleContentPosition={false}
        data={visibleSessions ?? []}
        keyExtractor={(session) => session.id}
        onScroll={handleScroll}
        contentContainerStyle={{
          paddingHorizontal: spacing.pageHorizontalMargin,
          paddingBottom: insets.bottom,
        }}
        ItemSeparatorComponent={() => <View style={{ height: spacing[2] }} />}
        ListHeaderComponent={
          <View style={{ gap: spacing[4], marginBottom: spacing[4] }}>
            <StreakCard stats={streakStats} />
            <HistoryActivityCalendar
              own={own}
              currentYearMonth={currentYearMonth}
              selectedDate={selectedDate}
              onMonthChange={(yearMonth) => {
                setCurrentYearMonth(yearMonth);
                setSelectedDate(undefined);
              }}
              onDateSelect={setSelectedDate}
            />
            {selectedDate && <WhoElseTrainedCard date={selectedDate} />}
          </View>
        }
        renderItem={({ item: session }) => (
          <Card mode="contained">
            <Card.Content>
              {/* The summary opens the workout, not the whole card: an accessible card would hide its own buttons
                  from VoiceOver. */}
              <Pressable
                testID="history-open-workout"
                accessibilityRole="button"
                accessibilityLabel={t('workout_detail.open.label', {
                  name: session.blueprint.name,
                  date: formatDate(session.date, { weekday: 'long', month: 'short', day: 'numeric' }),
                })}
                accessibilityHint={t('workout_detail.open.hint')}
                onPress={() => push(`/workout-detail?sessionId=${encodeURIComponent(session.id)}`)}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <SplitCardControl
                  titleContent={<SessionSummaryTitle showDate session={session} />}
                  mainContent={
                    <View style={{ gap: spacing[2] }}>
                      <SessionSummary isFilled showWeight session={session} />
                      <HistoryPrBadges records={personalRecords.get(session.id)} />
                    </View>
                  }
                />
                <ReactionSummary eventId={session.id} />
              </Pressable>
            </Card.Content>
            <CardActions style={{ marginTop: spacing[2] }}>
              <Tooltip title={t('workout.share_workout.button')}>
                <IconButton icon={'share'} mode="contained" onPress={() => handleSharePress(session)} />
              </Tooltip>
              <Tooltip title={t('workout.start_this.button')}>
                <IconButton mode="contained" icon={'playCircle'} onPress={() => startWorkout(session)} />
              </Tooltip>
              <Tooltip title={t('generic.delete.button')}>
                <IconButton mode="contained" icon={'delete'} onPress={() => deleteWorkout(session)} />
              </Tooltip>
              <Button
                onPress={() => onSelectSession(session)}
                icon="edit"
                mode="contained"
                testID="history-edit-workout"
              >
                <T keyName="workout.edit.button" />
              </Button>
            </CardActions>
          </Card>
        )}
        ListEmptyComponent={
          visibleSessions === undefined ? null : selectedDate ? (
            <View style={{ gap: spacing[4], alignItems: 'center' }}>
              <EmptyInfo>
                <LimitedHtml
                  value={t('history.calendar.no_sessions_on_day.message', {
                    date: formatDate(selectedDate, { day: 'numeric', month: 'long' }),
                  })}
                />
              </EmptyInfo>
              <Button
                mode="contained"
                icon="plus"
                testID="history-add-workout-on-day"
                onPress={() => createSessionAtDate(selectedDate)}
              >
                <T keyName="history.calendar.add_workout.button" />
              </Button>
            </View>
          ) : (
            <EmptyInfo>
              <LimitedHtml
                value={t('workout.no_sessions_in_month.message', {
                  month: formatDate(currentYearMonth.atDay(1), {
                    month: 'long',
                  }),
                })}
              />
            </EmptyInfo>
          )
        }
      />
      <ConfirmationDialog
        headline={t('workout.replace_current.confirm.title')}
        textContent={t('workout.replace_in_progress.confirm.body')}
        open={replaceCurrentSessionConfirmOpen}
        okText={t('generic.replace.button')}
        onOk={() => selectedWorkout && startWorkout(selectedWorkout, true)}
        onCancel={() => {
          setSelectedWorkout(undefined);
          setReplaceCurrentSessionConfirmOpen(false);
        }}
      />
      <ConfirmationDialog
        headline={t('workout.delete.confirm.title')}
        textContent={
          <LimitedHtml
            value={t('workout.delete.confirm.body', {
              sessionName: selectedWorkout?.blueprint.name ?? '',
              date: formatDate(selectedWorkout?.date ?? LocalDate.now(), {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }),
            })}
          />
        }
        open={deleteSelectedWorkoutConfirmOpen}
        okText={t('generic.delete.button')}
        onOk={() => selectedWorkout && deleteWorkout(selectedWorkout, true)}
        onCancel={() => {
          setSelectedWorkout(undefined);
          setDeleteSelectedWorkoutConfirmOpen(false);
        }}
      />
    </>
  );
}

function parseDateParam(date: string | undefined): LocalDate | undefined {
  if (!date) {
    return undefined;
  }
  try {
    return LocalDate.parse(date);
  } catch {
    return undefined;
  }
}
