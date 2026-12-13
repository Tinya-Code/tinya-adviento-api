import { IsNotEmpty, IsString } from 'class-validator';

export class FirebaseExchangeDto {
  @IsString()
  @IsNotEmpty()
  idToken!: string;
}
