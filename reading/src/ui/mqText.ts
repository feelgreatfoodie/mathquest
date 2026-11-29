// Math Quest's sign-in lines, copied because its screens cannot be imported here. mqText.test.ts holds each one equal to
// the Math Quest source.
export const MQ_TEXT = {
  // src/ui/screens/KidScreens.tsx (Landing)
  whoTitle: "Who's playing?",
  firstName: 'First name',
  nameThenPin: 'Type your first name, then your 4-digit PIN.',
  typePin: 'Type your 4-digit PIN.',
  // src/ui/screens/FirstScreen.tsx
  yourUsername: 'Your username',
  usernameRule: 'Letters, numbers and _ only.',
  checking: 'Checking…',
  unreachable: 'Could not reach Math Quest. Check the internet and try again.',
  passcodeTitle: 'Your passcode',
  typePasscode: 'Type your 4-digit passcode.',
  // src/App.tsx
  nameMismatch: "That name and PIN didn't match",
  usernameMismatch: "That username and passcode didn't match.",
} as const;
