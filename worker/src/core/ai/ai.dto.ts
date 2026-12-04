import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';

export class ReplySuggestionDto {
  @IsString()
  @Length(1, 2000)
  content!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @Length(0, 100)
  author?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  storeName?: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  provider?: string;
}

export class GenerateHighlightsDto {
  @IsString()
  @Matches(/^\d{1,20}$/)
  productId!: string;

  @IsOptional()
  @IsBoolean()
  force?: boolean;
}
