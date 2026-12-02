import { RoutineEditor } from '@/components/smart/routine-editor';
import { Weight } from '@/models/weight';
import { Stack, useLocalSearchParams } from 'expo-router';

export default function RoutineEditorPage() {
  const {
    sessionIndex,
    programId,
    new: isNew,
    routineId,
    slotId,
    baselineId,
    fromSets,
    load,
    unit,
  } = useLocalSearchParams<{
    sessionIndex: string;
    programId: string;
    /** "1" to start a new routine at `sessionIndex`, the end of the program. */
    new?: string;
    routineId?: string;
    slotId?: string;
    baselineId?: string;
    fromSets?: string;
    load?: string;
    unit?: string;
  }>();
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <RoutineEditor
        programId={programId}
        sessionIndex={Number(sessionIndex)}
        volumeEdit={
          routineId && slotId && baselineId && fromSets && load && (unit === 'kilograms' || unit === 'pounds')
            ? { routineId, slotId, baselineId, fromSets: Number(fromSets), load: new Weight(load, unit) }
            : undefined
        }
        isNew={isNew === '1'}
      />
    </>
  );
}
