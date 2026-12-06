export default function SchoolstubMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 54"
    >
      <path
        fill="#123dcc"
        d="M6 0h52a6 6 0 0 1 6 6v10a11 11 0 0 0 0 22v10a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V38a11 11 0 0 0 0-22V6a6 6 0 0 1 6-6Z"
      />
      <path
        fill="#fff"
        d="m44 13-5 7c-4-3-11-5-12-1-1 3 4 4 8 5 8 2 11 6 9 12-3 10-18 12-28 4l5-7c5 4 12 5 14 1 1-3-3-4-8-5-8-2-11-6-9-12 3-9 17-11 26-4Z"
      />
    </svg>
  );
}
