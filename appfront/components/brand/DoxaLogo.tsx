interface DoxaLogoProps {
  className?: string;
  size?: "sm" | "lg";
}

export function DoxaLogo({ className = "", size = "sm" }: DoxaLogoProps) {
  const dimensions =
    size === "lg"
      ? { width: 320, height: 96, textSize: "text-[52px]" }
      : { width: 124, height: 38, textSize: "text-[22px]" };

  return (
    <div
      className={`inline-flex items-center gap-2.5 select-none ${className}`}
      aria-label="Doxa"
    >
      <svg
        width={size === "lg" ? 88 : 34}
        height={size === "lg" ? 88 : 34}
        viewBox="0 0 88 88"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M8 12H46C65.8823 12 82 28.1177 82 48C82 67.8823 65.8823 84 46 84H8V12Z"
          fill="#7A1F3D"
        />
        <path
          d="M8 46C22 36 34 36 46 44C58 52 70 50 81 40C81.6 42.6 82 45.2 82 48C82 54.4 80.3 60.4 77.4 65.6C67 72 55 72 44 65C32 57.5 20 58 8 66V46Z"
          fill="#BB8E9B"
        />
        <path
          d="M8 66C20 58 32 57.5 44 65C55 72 67 72 77.4 65.6C75.5 69 73 72.1 70.1 74.7C60 79 49 79 39 73C28 66.5 18 67 8 74V66Z"
          fill="#FDFDFD"
        />
      </svg>
      <span
        className={`font-sans font-extrabold tracking-tight text-[#7A1F3D] ${dimensions.textSize}`}
      >
        Doxa
      </span>
    </div>
  );
}
