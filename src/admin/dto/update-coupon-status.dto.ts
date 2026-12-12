import { IsIn } from 'class-validator';

export type CouponStatusUpdate = 'issued' | 'redeemed';

export class UpdateCouponStatusDto {
  @IsIn(['issued', 'redeemed'])
  status!: CouponStatusUpdate;
}
