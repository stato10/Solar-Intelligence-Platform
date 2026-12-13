import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { NormalizeEmail } from "./normalize-email";

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName!: string;

  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // bcrypt only uses the first 72 bytes; reject longer passwords rather
  // than silently ignoring the tail.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}
