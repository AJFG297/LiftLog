import { importShareText } from '@/store/program';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useDispatch } from 'react-redux';

export function ReceiveShare() {
  const { d } = useLocalSearchParams<{ d?: string | string[] }>();
  const router = useRouter();
  const isFocused = useIsFocused();
  const dispatch = useDispatch();
  const handled = useRef(false);

  useEffect(() => {
    if (!isFocused || handled.current) {
      return;
    }
    handled.current = true;
    dispatch(importShareText({ text: typeof d === 'string' ? d : '' }));
    // Warm links can return to the screen that was open. A cold link normally has
    // the anchored tabs underneath it, with replacement as the no-history fallback.
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [d, dispatch, isFocused, router]);

  return null;
}

export default ReceiveShare;
