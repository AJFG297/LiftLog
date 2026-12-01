export { DefaultTheme } from 'expo-router/build/react-navigation/native/theming/DefaultTheme';
export { DarkTheme } from 'expo-router/build/react-navigation/native/theming/DarkTheme';
export { ThemeProvider } from 'expo-router/build/react-navigation/core/theming/ThemeProvider';

export function useRouter() {
  return {
    push() {
      throw new Error('Native routine navigation is outside the browser slice');
    },
  };
}
