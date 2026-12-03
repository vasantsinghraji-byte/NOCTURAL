import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentRef } from 'react';
import { Keyboard, Platform, ScrollView, TextInput, type ScrollViewProps } from 'react-native';
import { revealOffset } from './formScroll';

type ScrollRef = ComponentRef<typeof ScrollView>;

/**
 * ScrollView for screens with text fields. On Android 16+ the app is drawn edge
 * to edge: the root layout shrinks the screen above the keyboard (app/_layout.tsx),
 * but nothing scrolls the field you tapped back into view any more. Once the
 * keyboard is up, this scrolls the focused field, with room for the button under
 * it, into view. Only the scroll view that holds that field moves (screens kept
 * behind in the stack don't).
 */
export const FormScrollView = forwardRef<ScrollRef, ScrollViewProps>(function FormScrollView({ onScroll, onLayout, scrollEventThrottle, ...props }, ref) {
  const scroll = useRef<ScrollRef>(null);
  useImperativeHandle(ref, () => scroll.current as ScrollRef);
  const scrollY = useRef(0);
  const viewport = useRef(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined; // iOS screens use KeyboardAvoidingView + the system's own scrolling
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reveal = () => {
      const input = TextInput.State.currentlyFocusedInput();
      const sv = scroll.current;
      const content = sv?.getInnerViewRef();
      if (!input || !sv || !content) return;
      // Fails (and does nothing) when the field isn't inside this scroll view.
      input.measureLayout(content, (_x, top, _w, height) => {
        const to = revealOffset({ fieldTop: top, fieldHeight: height, scrollY: scrollY.current, viewport: viewport.current });
        if (to !== null) sv.scrollTo({ y: to, animated: true });
      }, () => undefined);
    };
    // Wait for the screen to shrink above the keyboard first.
    const sub = Keyboard.addListener('keyboardDidShow', () => { clearTimeout(timer); timer = setTimeout(reveal, 250); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);

  return (
    <ScrollView
      ref={scroll}
      {...props}
      scrollEventThrottle={scrollEventThrottle ?? 32}
      onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y; onScroll?.(e); }}
      onLayout={(e) => { viewport.current = e.nativeEvent.layout.height; onLayout?.(e); }}
    />
  );
});
