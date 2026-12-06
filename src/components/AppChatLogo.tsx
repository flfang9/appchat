export function AppChatLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="AppChat"
    >
      <rect width="32" height="32" rx="8" fill="#09090B" />
      <path
        d="M9.5 11.5C9.5 10.3954 10.3954 9.5 11.5 9.5H20.5C21.6046 9.5 22.5 10.3954 22.5 11.5V15.5C22.5 16.6046 21.6046 17.5 20.5 17.5H15.2L11.5 20.5V17.5C10.3954 17.5 9.5 16.6046 9.5 15.5V11.5Z"
        fill="#FFFFFF"
      />
      <circle cx="20.5" cy="21.5" r="2.25" fill="#10B981" />
    </svg>
  );
}
